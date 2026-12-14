"""Razorpay payments: order creation, signature verification and webhooks.

Signatures are verified locally with HMAC-SHA256 exactly as Razorpay documents:
  checkout:  HMAC(key_secret,     f"{razorpay_order_id}|{razorpay_payment_id}")
  webhook:   HMAC(webhook_secret, raw_request_body)
"""

import hashlib
import hmac
import logging
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import Order, OrderStatus, Payment, PaymentStatus, User, WebhookEvent
from app.services import orders as order_service

log = logging.getLogger(__name__)

PAYABLE = {OrderStatus.PENDING_PAYMENT, OrderStatus.PAYMENT_FAILED}


class PaymentError(Exception):
    pass


class PaymentsNotConfigured(PaymentError):
    pass


class PaymentRejected(PaymentError):
    """Razorpay refused to start the payment."""


class GatewayUnavailable(PaymentError):
    """Razorpay couldn't be reached."""


def to_paise(amount: Decimal) -> int:
    return int((amount * 100).quantize(Decimal("1")))


def _hmac_hex(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()


def verify_checkout_signature(order_id: str, payment_id: str, signature: str) -> bool:
    if not settings.razorpay_key_secret:
        raise PaymentsNotConfigured("Razorpay keys are not configured")
    expected = _hmac_hex(settings.razorpay_key_secret, f"{order_id}|{payment_id}".encode())
    return hmac.compare_digest(expected, signature)


def verify_webhook_signature(body: bytes, signature: str | None) -> bool:
    if not settings.razorpay_webhook_secret:
        raise PaymentsNotConfigured("Razorpay webhook secret is not configured")
    if not signature:
        return False
    return hmac.compare_digest(_hmac_hex(settings.razorpay_webhook_secret, body), signature)


class RazorpayGateway:
    """Thin wrapper so tests can swap out the network call."""

    def create_order(self, amount_paise: int, currency: str, receipt: str, notes: dict) -> dict:
        if not (settings.razorpay_key_id and settings.razorpay_key_secret):
            raise PaymentsNotConfigured(
                "Payments need RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET (test-mode keys work)"
            )
        import razorpay

        client = razorpay.Client(auth=(settings.razorpay_key_id, settings.razorpay_key_secret))
        try:
            return client.order.create(
                {"amount": amount_paise, "currency": currency, "receipt": receipt, "notes": notes}
            )
        except razorpay.errors.BadRequestError as e:
            if "maximum amount" in str(e).lower():
                raise PaymentRejected(
                    "Razorpay refused the amount as over this account's limit. "
                    "Set RAZORPAY_MAX_PAYMENT in backend/.env to the account's limit."
                ) from e
            raise PaymentRejected(f"Razorpay couldn't start this payment: {e}") from e
        except (razorpay.errors.ServerError, OSError) as e:
            raise GatewayUnavailable("Couldn't reach Razorpay. Please try again in a moment.") from e

    def order_payments(self, provider_order_id: str) -> list[dict]:
        """The payment attempts Razorpay has for one of its orders."""
        if not (settings.razorpay_key_id and settings.razorpay_key_secret):
            return []
        import razorpay

        client = razorpay.Client(auth=(settings.razorpay_key_id, settings.razorpay_key_secret))
        return client.order.payments(provider_order_id).get("items", [])


gateway = RazorpayGateway()


def parts_for(order: Order) -> tuple[int, int]:
    """(this part, all parts) of an order paid in parts of at most the Razorpay limit."""
    limit = Decimal(settings.razorpay_max_payment)
    total_parts = max(1, int((order.total / limit).to_integral_value(rounding="ROUND_CEILING")))
    paid_parts = sum(1 for p in order.payments if p.status == PaymentStatus.CAPTURED)
    return min(paid_parts + 1, total_parts), total_parts


def start_payment(db: Session, user: User, order: Order) -> tuple[Payment, Order]:
    if order.status not in PAYABLE:
        raise PaymentError(f"Order is {order.status.value} and cannot be paid")
    # Big orders are paid in parts: this part is what's left, up to Razorpay's limit.
    remaining = order.total - order_service.amount_paid(order)
    if remaining <= 0:
        raise PaymentError("This order is already paid")
    amount = min(remaining, Decimal(settings.razorpay_max_payment))
    # Reuse an open Razorpay order for the same amount instead of creating duplicates.
    existing = next(
        (p for p in order.payments if p.status == PaymentStatus.CREATED and p.amount == amount),
        None,
    )
    if existing:
        return existing, order
    rp_order = gateway.create_order(
        to_paise(amount),
        order.currency,
        receipt=order.order_number,
        notes={"order_number": order.order_number, "user_id": str(user.id)},
    )
    payment = Payment(
        order_id=order.id,
        provider="razorpay",
        provider_order_id=rp_order["id"],
        amount=amount,
        currency=order.currency,
        status=PaymentStatus.CREATED,
    )
    db.add(payment)
    db.commit()
    db.refresh(payment)
    return payment, order


def _payment_by_provider_order(db: Session, provider_order_id: str) -> Payment | None:
    return db.scalar(
        select(Payment).where(Payment.provider_order_id == provider_order_id).with_for_update()
    )


def mark_captured(db: Session, payment: Payment, provider_payment_id: str, raw: dict | None = None) -> Payment:
    """Idempotently record a successful payment and mark the order paid."""
    if payment.status == PaymentStatus.CAPTURED:
        return payment
    payment.status = PaymentStatus.CAPTURED
    payment.provider_payment_id = provider_payment_id
    payment.failure_reason = None
    if raw is not None:
        payment.raw_event = raw
    order = payment.order
    db.flush()
    fully_paid = order_service.amount_paid(order) >= order.total
    if order.status in PAYABLE and fully_paid:
        order_service.transition(db, order, OrderStatus.PAID, commit=False)
    elif order.status == OrderStatus.PAYMENT_FAILED:
        # A part went through after an earlier failure: the rest is still to pay.
        order_service.transition(db, order, OrderStatus.PENDING_PAYMENT, commit=False)
    elif order.status == OrderStatus.CANCELLED:
        # Money arrived after the order expired: keep the record and flag for refund.
        payment.failure_reason = "Order was cancelled before payment completed; refund required"
        log.warning("Payment %s captured for cancelled order %s", provider_payment_id, order.order_number)
    db.commit()
    return payment


def mark_failed(db: Session, payment: Payment, reason: str | None, raw: dict | None = None) -> Payment:
    if payment.status == PaymentStatus.CAPTURED:
        return payment  # a later success wins over an earlier failure event
    payment.status = PaymentStatus.FAILED
    payment.failure_reason = (reason or "Payment failed")[:500]
    if raw is not None:
        payment.raw_event = raw
    if payment.order.status == OrderStatus.PENDING_PAYMENT:
        order_service.transition(db, payment.order, OrderStatus.PAYMENT_FAILED, commit=False)
    db.commit()
    return payment


def reconcile(db: Session, order: Order) -> Order:
    """Ask Razorpay about open payments for an unpaid order.

    The page confirms a payment when Razorpay's window reports success; if the
    shopper closed the browser first (and no webhook can reach this server, as on
    a laptop), the money is taken but the order would stay unpaid. This catches it.
    """
    if order.status not in PAYABLE:
        return order
    for payment in [p for p in order.payments if p.status == PaymentStatus.CREATED]:
        try:
            attempts = gateway.order_payments(payment.provider_order_id)
        except Exception:  # Razorpay unreachable: try again next time
            log.warning("Couldn't check Razorpay order %s", payment.provider_order_id, exc_info=True)
            continue
        captured = next((a for a in attempts if a.get("status") == "captured"), None)
        if captured:
            log.info("Payment %s for order %s found by reconciliation", captured.get("id"), order.order_number)
            mark_captured(db, payment, captured.get("id") or "", raw={"reconciled": captured})
    return order


def verify_checkout(db: Session, user: User, rp_order_id: str, rp_payment_id: str, signature: str) -> Order:
    payment = _payment_by_provider_order(db, rp_order_id)
    if payment is None or payment.order.user_id != user.id:
        raise PaymentError("Payment not found")
    if not verify_checkout_signature(rp_order_id, rp_payment_id, signature):
        raise PaymentError("Payment signature verification failed")
    mark_captured(db, payment, rp_payment_id)
    return payment.order


def handle_webhook(db: Session, event_id: str | None, event: dict) -> str:
    event_type = event.get("event", "")
    if event_id:
        db.add(WebhookEvent(provider="razorpay", event_id=event_id, event_type=event_type))
        try:
            db.flush()
        except IntegrityError:
            db.rollback()
            return "duplicate"

    entity = (event.get("payload", {}).get("payment", {}) or {}).get("entity", {})
    rp_order_id = entity.get("order_id") or (
        event.get("payload", {}).get("order", {}).get("entity", {}).get("id")
    )
    payment = _payment_by_provider_order(db, rp_order_id) if rp_order_id else None
    if payment is None:
        db.commit()
        return "ignored"

    if event_type in ("payment.captured", "order.paid"):
        mark_captured(db, payment, entity.get("id") or payment.provider_payment_id or "", raw=event)
        return "captured"
    if event_type == "payment.failed":
        mark_failed(db, payment, entity.get("error_description"), raw=event)
        return "failed"
    db.commit()
    return "ignored"
