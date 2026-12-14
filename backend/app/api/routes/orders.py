from fastapi import APIRouter, HTTPException, status

from app.api.deps import DB, CurrentUser
from app.schemas.order import CheckoutRequest, OrderOut
from app.models import PaymentStatus
from app.services import orders as order_service
from app.services import payments

router = APIRouter(prefix="/orders", tags=["orders"])


@router.post("/checkout", response_model=OrderOut, status_code=status.HTTP_201_CREATED)
def checkout(payload: CheckoutRequest, user: CurrentUser, db: DB):
    try:
        return order_service.checkout(db, user, payload.address_id, payload.payment_method)
    except order_service.OrderError as e:
        code = status.HTTP_404_NOT_FOUND if "not found" in str(e) else status.HTTP_409_CONFLICT
        raise HTTPException(code, str(e))


@router.get("", response_model=list[OrderOut])
def list_my_orders(user: CurrentUser, db: DB):
    return order_service.list_orders(db, user=user)


@router.get("/{order_number}", response_model=OrderOut)
def get_my_order(order_number: str, user: CurrentUser, db: DB):
    order = order_service.get_order(db, order_number, user=user)
    if order is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    if order.status in payments.PAYABLE and any(p.status == PaymentStatus.CREATED for p in order.payments):
        # Paid, but the browser closed before telling us? Ask Razorpay.
        payments.reconcile(db, order)
        order = order_service.get_order(db, order_number, user=user)
    return order


@router.post("/{order_number}/cancel", response_model=OrderOut)
def cancel_my_order(order_number: str, user: CurrentUser, db: DB):
    order = order_service.get_order(db, order_number, user=user)
    if order is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    try:
        return order_service.cancel_by_customer(db, order)
    except order_service.OrderError as e:
        raise HTTPException(status.HTTP_409_CONFLICT, str(e))
