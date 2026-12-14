import hashlib
import hmac
import json

import pytest

from app.core.config import settings
from app.models import Order, Payment
from app.services import payments
from tests.conftest import ADDRESS, auth_header

KEY_SECRET = "test_key_secret"
WEBHOOK_SECRET = "test_webhook_secret"


class FakeGateway:
    def __init__(self):
        self.calls = 0

    def create_order(self, amount_paise, currency, receipt, notes):
        self.calls += 1
        return {"id": f"order_fake{self.calls}", "amount": amount_paise, "currency": currency}

    # What Razorpay reports for each of its orders (for reconciliation).
    attempts: dict = {}

    def order_payments(self, provider_order_id):
        return self.attempts.get(provider_order_id, [])


@pytest.fixture()
def razorpay(monkeypatch):
    monkeypatch.setattr(settings, "razorpay_key_id", "rzp_test_key")
    monkeypatch.setattr(settings, "razorpay_key_secret", KEY_SECRET)
    monkeypatch.setattr(settings, "razorpay_webhook_secret", WEBHOOK_SECRET)
    fake = FakeGateway()
    monkeypatch.setattr(payments, "gateway", fake)
    return fake


def sign(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


@pytest.fixture()
def placed_order(client, customer, catalog_data):
    h = auth_header(customer[1])
    address_id = client.post("/api/users/me/addresses", headers=h, json=ADDRESS).json()["id"]
    client.post("/api/cart/items", headers=h, json={"product_id": catalog_data["cotton-casual-t-shirt"].id})
    order = client.post("/api/orders/checkout", headers=h, json={"address_id": address_id}).json()
    return h, order


def test_not_configured_returns_503(client, placed_order, monkeypatch):
    monkeypatch.setattr(settings, "razorpay_key_id", None)
    monkeypatch.setattr(settings, "razorpay_key_secret", None)
    h, order = placed_order
    r = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]})
    assert r.status_code == 503


def test_create_and_verify_payment(client, razorpay, placed_order):
    h, order = placed_order
    r = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]})
    assert r.status_code == 200
    checkout = r.json()
    assert checkout["amount"] == 84800  # 799 + 49 shipping, in paise
    assert checkout["key_id"] == "rzp_test_key"

    # Asking again reuses the same Razorpay order.
    again = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]})
    assert again.json()["razorpay_order_id"] == checkout["razorpay_order_id"]
    assert razorpay.calls == 1

    bad = client.post("/api/payments/razorpay/verify", headers=h, json={
        "razorpay_order_id": checkout["razorpay_order_id"],
        "razorpay_payment_id": "pay_123",
        "razorpay_signature": "forged",
    })
    assert bad.status_code == 400

    sig = sign(KEY_SECRET, f"{checkout['razorpay_order_id']}|pay_123".encode())
    r = client.post("/api/payments/razorpay/verify", headers=h, json={
        "razorpay_order_id": checkout["razorpay_order_id"],
        "razorpay_payment_id": "pay_123",
        "razorpay_signature": sig,
    })
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "PAID" and body["paid_at"]
    assert body["payments"][0]["status"] == "CAPTURED"

    # A paid order can't start another payment.
    r = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]})
    assert r.status_code == 409


def test_cannot_verify_someone_elses_payment(client, razorpay, placed_order, admin):
    h, order = placed_order
    checkout = client.post("/api/payments/razorpay/order", headers=h,
                           json={"order_number": order["order_number"]}).json()
    sig = sign(KEY_SECRET, f"{checkout['razorpay_order_id']}|pay_1".encode())
    r = client.post("/api/payments/razorpay/verify", headers=auth_header(admin[1]), json={
        "razorpay_order_id": checkout["razorpay_order_id"], "razorpay_payment_id": "pay_1",
        "razorpay_signature": sig,
    })
    assert r.status_code == 404


def _webhook(client, event: dict, event_id: str, secret: str = WEBHOOK_SECRET):
    body = json.dumps(event).encode()
    return client.post("/api/payments/razorpay/webhook", content=body, headers={
        "X-Razorpay-Signature": sign(secret, body),
        "X-Razorpay-Event-Id": event_id,
        "Content-Type": "application/json",
    })


def _event(kind: str, rp_order_id: str, payment_id: str = "pay_wh", **extra) -> dict:
    return {"event": kind, "payload": {"payment": {"entity": {
        "id": payment_id, "order_id": rp_order_id, **extra}}}}


def test_webhook_failure_then_capture_is_idempotent(client, db, razorpay, placed_order):
    h, order = placed_order
    rp_id = client.post("/api/payments/razorpay/order", headers=h,
                        json={"order_number": order["order_number"]}).json()["razorpay_order_id"]

    assert _webhook(client, _event("payment.captured", rp_id), "evt_1", secret="wrong").status_code == 400

    r = _webhook(client, _event("payment.failed", rp_id, error_description="Card declined"), "evt_2")
    assert r.json()["status"] == "failed"
    o = db.query(Order).one()
    db.refresh(o)
    assert o.status.value == "PAYMENT_FAILED"

    r = _webhook(client, _event("payment.captured", rp_id), "evt_3")
    assert r.json()["status"] == "captured"
    assert _webhook(client, _event("payment.captured", rp_id), "evt_3").json()["status"] == "duplicate"
    db.refresh(o)
    assert o.status.value == "PAID"

    # A late failure event doesn't undo a captured payment.
    _webhook(client, _event("payment.failed", rp_id), "evt_4")
    db.refresh(o)
    assert o.status.value == "PAID"


def test_payment_for_cancelled_order_is_flagged_for_refund(client, db, razorpay, placed_order):
    h, order = placed_order
    rp_id = client.post("/api/payments/razorpay/order", headers=h,
                        json={"order_number": order["order_number"]}).json()["razorpay_order_id"]
    client.post(f"/api/orders/{order['order_number']}/cancel", headers=h)
    _webhook(client, _event("payment.captured", rp_id), "evt_late")
    payment = db.query(Payment).one()
    db.refresh(payment)
    assert payment.status.value == "CAPTURED"
    assert "refund required" in payment.failure_reason
    assert db.query(Order).one().status.value == "CANCELLED"


def test_unknown_order_webhook_is_ignored(client, razorpay):
    assert _webhook(client, _event("payment.captured", "order_unknown"), "evt_x").json()["status"] == "ignored"


def test_razorpay_refusal_is_explained_not_a_500(client, razorpay, placed_order, monkeypatch):
    def refuse(*args, **kwargs):
        raise payments.PaymentRejected("Online payment is limited to 500,000 rupees per order.")

    monkeypatch.setattr(razorpay, "create_order", refuse)
    h, order = placed_order
    r = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]})
    assert r.status_code == 422 and "500,000 rupees" in r.json()["detail"]


def test_big_orders_are_paid_in_parts(client, db, customer, catalog_data, razorpay):
    """Razorpay takes at most 5 lakh at a time: a bigger order is paid in parts."""
    h = auth_header(customer[1])
    address_id = client.post("/api/users/me/addresses", headers=h, json=ADDRESS).json()["id"]
    laptop = catalog_data["lenovo-laptop"]
    laptop.price = 300000
    laptop.stock_quantity = 10
    db.commit()
    client.post("/api/cart/items", headers=h, json={"product_id": laptop.id, "quantity": 2})
    r = client.post("/api/orders/checkout", headers=h, json={"address_id": address_id, "payment_method": "ONLINE"})
    assert r.status_code == 201, r.text
    order = r.json()
    total_paise = int(round(float(order["total"]) * 100))

    paid = 0
    for part in (1, 2):
        r = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]})
        assert r.status_code == 200, r.text
        co = r.json()
        assert (co["part"], co["parts"]) == (part, 2) and co["order_total"] == total_paise
        assert co["amount"] == min(50000000, total_paise - paid)
        # Asking again before paying reuses the same Razorpay order.
        again = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]})
        assert again.json()["razorpay_order_id"] == co["razorpay_order_id"]

        pid = f"pay_part{part}"
        sig = sign(KEY_SECRET, f"{co['razorpay_order_id']}|{pid}".encode())
        r = client.post("/api/payments/razorpay/verify", headers=h, json={
            "razorpay_order_id": co["razorpay_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig,
        })
        assert r.status_code == 200, r.text
        paid += co["amount"]
        if part == 1:
            assert r.json()["status"] == "PENDING_PAYMENT"
            # Partly paid: not cancellable online, and not expired as unpaid.
            assert client.post(f"/api/orders/{order['order_number']}/cancel", headers=h).status_code == 409
            from app.services.orders import cancel_stale_pending_orders

            db.query(Order).filter_by(order_number=order["order_number"]).update({"created_at": Order.created_at - __import__("datetime").timedelta(days=1)})
            db.commit()
            assert cancel_stale_pending_orders(db) == 0
        else:
            assert r.json()["status"] == "PAID"
    assert paid == total_paise
    r = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]})
    assert r.status_code == 409


def test_database_outage_is_a_clear_503(client):
    from sqlalchemy.exc import OperationalError

    from app.db.session import get_db
    from app.main import app

    class DownSession:
        def __getattr__(self, name):
            def fail(*args, **kwargs):
                raise OperationalError("SELECT 1", {}, Exception("the database system is in recovery mode"))

            return fail

    saved = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = lambda: DownSession()
    try:
        r = client.get("/api/categories")
    finally:
        app.dependency_overrides[get_db] = saved
    assert r.status_code == 503 and "try again" in r.json()["detail"]


def test_payment_with_browser_closed_is_found_by_asking_razorpay(client, db, razorpay, placed_order):
    h, order = placed_order
    co = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]}).json()
    # Nothing paid yet: the order stays unpaid.
    assert client.get(f"/api/orders/{order['order_number']}", headers=h).json()["status"] == "PENDING_PAYMENT"
    # The shopper paid, then closed the browser before the page could confirm it.
    razorpay.attempts = {co["razorpay_order_id"]: [
        {"id": "pay_failed1", "status": "failed"},
        {"id": "pay_closed1", "status": "captured"},
    ]}
    r = client.get(f"/api/orders/{order['order_number']}", headers=h).json()
    assert r["status"] == "PAID"
    assert r["payments"][0]["provider_payment_id"] == "pay_closed1"


def test_expiry_keeps_orders_paid_with_the_browser_closed(client, db, razorpay, placed_order):
    import datetime

    from app.services.orders import cancel_stale_pending_orders

    h, order = placed_order
    co = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]}).json()
    razorpay.attempts = {co["razorpay_order_id"]: [{"id": "pay_late", "status": "captured"}]}
    db.query(Order).filter_by(order_number=order["order_number"]).update(
        {"created_at": Order.created_at - datetime.timedelta(days=1)}
    )
    db.commit()
    assert cancel_stale_pending_orders(db) == 0
    assert client.get(f"/api/orders/{order['order_number']}", headers=h).json()["status"] == "PAID"
