import json
import logging

from fastapi import APIRouter, HTTPException, Request, status

from app.api.deps import DB, CurrentUser
from app.core.config import settings
from app.schemas.order import OrderOut
from app.schemas.payment import RazorpayCheckoutOut, StartPaymentRequest, VerifyPaymentRequest
from app.services import orders as order_service
from app.services import payments

router = APIRouter(prefix="/payments/razorpay", tags=["payments"])
log = logging.getLogger(__name__)


@router.post("/order", response_model=RazorpayCheckoutOut)
def create_payment(payload: StartPaymentRequest, user: CurrentUser, db: DB):
    order = order_service.get_order(db, payload.order_number, user=user)
    if order is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    try:
        payment, order = payments.start_payment(db, user, order)
    except payments.PaymentsNotConfigured as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e))
    except payments.PaymentRejected as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(e))
    except payments.GatewayUnavailable as e:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(e))
    except payments.PaymentError as e:
        raise HTTPException(status.HTTP_409_CONFLICT, str(e))
    return RazorpayCheckoutOut(
        key_id=settings.razorpay_key_id or "",
        razorpay_order_id=payment.provider_order_id,
        part=payments.parts_for(order)[0],
        parts=payments.parts_for(order)[1],
        order_total=payments.to_paise(order.total),
        amount=payments.to_paise(payment.amount),
        currency=payment.currency,
        order_number=order.order_number,
        name=user.full_name,
        email=user.email,
    )


@router.post("/verify", response_model=OrderOut)
def verify_payment(payload: VerifyPaymentRequest, user: CurrentUser, db: DB):
    try:
        order = payments.verify_checkout(
            db, user, payload.razorpay_order_id, payload.razorpay_payment_id, payload.razorpay_signature
        )
    except payments.PaymentsNotConfigured as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e))
    except payments.PaymentError as e:
        code = status.HTTP_404_NOT_FOUND if "not found" in str(e) else status.HTTP_400_BAD_REQUEST
        raise HTTPException(code, str(e))
    return order_service.get_order(db, order.order_number)


@router.post("/webhook", status_code=status.HTTP_200_OK)
async def razorpay_webhook(request: Request, db: DB):
    body = await request.body()
    try:
        valid = payments.verify_webhook_signature(body, request.headers.get("X-Razorpay-Signature"))
    except payments.PaymentsNotConfigured as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(e))
    if not valid:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid webhook signature")
    try:
        event = json.loads(body)
    except json.JSONDecodeError:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid JSON")
    result = payments.handle_webhook(db, request.headers.get("X-Razorpay-Event-Id"), event)
    log.info("Razorpay webhook %s -> %s", event.get("event"), result)
    return {"status": result}
