import secrets
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.core.security import utcnow
from app.models import Address, Cart, Order, OrderItem, OrderStatus, PaymentMethod, Product, User
from app.services.cart import shipping_fee_for


class OrderError(ValueError):
    pass


S = OrderStatus
ALLOWED_TRANSITIONS: dict[OrderStatus, set[OrderStatus]] = {
    S.PENDING_PAYMENT: {S.PAID, S.PAYMENT_FAILED, S.CANCELLED},
    S.PAYMENT_FAILED: {S.PAID, S.PENDING_PAYMENT, S.CANCELLED},
    S.PAID: {S.PROCESSING, S.CANCELLED},
    S.PROCESSING: {S.SHIPPED, S.CANCELLED},
    S.SHIPPED: {S.DELIVERED},
    S.DELIVERED: set(),
    S.CANCELLED: set(),
}
CUSTOMER_CANCELLABLE = {S.PENDING_PAYMENT, S.PAYMENT_FAILED}


def generate_order_number() -> str:
    return f"VM{utcnow():%Y%m%d}{secrets.token_hex(3).upper()}"


ORDER_LOAD = (selectinload(Order.items), selectinload(Order.payments))


def get_order(db: Session, order_number: str, user: User | None = None) -> Order | None:
    stmt = select(Order).where(Order.order_number == order_number).options(*ORDER_LOAD)
    if user is not None:
        stmt = stmt.where(Order.user_id == user.id)
    return db.scalar(stmt)


def list_orders(db: Session, user: User | None = None, status: OrderStatus | None = None) -> list[Order]:
    stmt = select(Order).options(*ORDER_LOAD).order_by(Order.created_at.desc(), Order.id.desc())
    if user is not None:
        stmt = stmt.where(Order.user_id == user.id)
    if status is not None:
        stmt = stmt.where(Order.status == status)
    return list(db.scalars(stmt))


def _address_snapshot(address: Address) -> dict:
    fields = (
        "label", "full_name", "phone", "address_line1", "address_line2",
        "city", "state", "postal_code", "country",
    )
    return {f: getattr(address, f) for f in fields}


def checkout(
    db: Session,
    user: User,
    address_id: int,
    payment_method: PaymentMethod = PaymentMethod.ONLINE,
) -> Order:
    """Turn the cart into an order and reserve its stock.

    Online orders wait for payment; cash-on-delivery orders are confirmed at once.
    """
    address = db.scalar(
        select(Address).where(Address.id == address_id, Address.user_id == user.id)
    )
    if address is None:
        raise OrderError("Address not found")

    cart = db.scalar(
        select(Cart).where(Cart.user_id == user.id).options(selectinload(Cart.items))
    )
    if cart is None or not cart.items:
        raise OrderError("Your cart is empty")

    # Lock the product rows, in id order to avoid deadlocks, so concurrent
    # checkouts cannot both take the last unit.
    product_ids = sorted(i.product_id for i in cart.items)
    products = {
        p.id: p
        for p in db.scalars(
            select(Product).where(Product.id.in_(product_ids)).order_by(Product.id).with_for_update()
        )
    }

    order = Order(
        order_number=generate_order_number(),
        user_id=user.id,
        status=OrderStatus.PROCESSING if payment_method == PaymentMethod.COD else OrderStatus.PENDING_PAYMENT,
        payment_method=payment_method,
        currency=settings.currency,
        shipping_address=_address_snapshot(address),
        subtotal=Decimal("0.00"),
        shipping_fee=Decimal("0.00"),
        total=Decimal("0.00"),
    )
    subtotal = Decimal("0.00")
    for item in cart.items:
        product = products.get(item.product_id)
        if product is None or not product.is_active or not product.is_published:
            db.rollback()
            raise OrderError("A product in your cart is no longer available")
        if item.quantity > product.stock_quantity:
            name = product.name
            stock = product.stock_quantity
            db.rollback()
            raise OrderError(f"Only {stock} of {name} left in stock")
        line_total = (product.price * item.quantity).quantize(Decimal("0.01"))
        subtotal += line_total
        product.stock_quantity -= item.quantity
        order.items.append(
            OrderItem(
                product_id=product.id,
                product_name=product.name,
                product_slug=product.slug,
                unit_price=product.price,
                quantity=item.quantity,
                line_total=line_total,
            )
        )
    order.subtotal = subtotal
    order.shipping_fee = shipping_fee_for(subtotal)
    order.total = subtotal + order.shipping_fee
    db.add(order)
    cart.items.clear()
    db.commit()
    return get_order(db, order.order_number)


def _release_stock(db: Session, order: Order) -> None:
    product_ids = sorted(i.product_id for i in order.items if i.product_id)
    products = {
        p.id: p
        for p in db.scalars(
            select(Product).where(Product.id.in_(product_ids)).order_by(Product.id).with_for_update()
        )
    }
    for item in order.items:
        if item.product_id in products:
            products[item.product_id].stock_quantity += item.quantity


def transition(db: Session, order: Order, new_status: OrderStatus, commit: bool = True) -> Order:
    if new_status == order.status:
        return order
    if new_status not in ALLOWED_TRANSITIONS[order.status]:
        raise OrderError(
            f"Cannot change order from {order.status.value} to {new_status.value}"
        )
    if new_status == OrderStatus.CANCELLED:
        _release_stock(db, order)
        order.cancelled_at = utcnow()
    if new_status == OrderStatus.PAID:
        order.paid_at = utcnow()
    order.status = new_status
    if commit:
        db.commit()
    return order


def amount_paid(order: Order) -> Decimal:
    """What has been paid online so far (big orders are paid in parts)."""
    from app.models.payment import PaymentStatus

    return sum((p.amount for p in order.payments if p.status == PaymentStatus.CAPTURED), Decimal("0.00"))


def cancel_by_customer(db: Session, order: Order) -> Order:
    if amount_paid(order) > 0 and order.status in (OrderStatus.PENDING_PAYMENT, OrderStatus.PAYMENT_FAILED):
        raise OrderError(
            "Part of this order is already paid, so it can't be cancelled online. "
            "Pay the rest, or contact support for a refund."
        )
    # Cash-on-delivery orders can be cancelled until they ship.
    cod_unshipped = order.payment_method == PaymentMethod.COD and order.status == OrderStatus.PROCESSING
    if order.status not in CUSTOMER_CANCELLABLE and not cod_unshipped:
        raise OrderError(
            "This order can no longer be cancelled online. Please contact support."
        )
    return transition(db, order, OrderStatus.CANCELLED)


def cancel_stale_pending_orders(db: Session, older_than_minutes: int | None = None) -> int:
    """Cancel unpaid orders past the payment window, releasing their stock."""
    from datetime import timedelta

    minutes = older_than_minutes or settings.pending_order_ttl_minutes
    cutoff = utcnow() - timedelta(minutes=minutes)
    stale = db.scalars(
        select(Order)
        .where(
            Order.status.in_([OrderStatus.PENDING_PAYMENT, OrderStatus.PAYMENT_FAILED]),
            Order.created_at < cutoff,
        )
        .options(*ORDER_LOAD)
    ).all()
    # Paid after all, with the browser closed before it could say so? Ask Razorpay first.
    from app.services import payments

    for order in stale:
        payments.reconcile(db, order)
    # Paid, or partly paid (a big order paid in parts): keep it.
    stale = [o for o in stale if o.status in (OrderStatus.PENDING_PAYMENT, OrderStatus.PAYMENT_FAILED) and amount_paid(o) == 0]
    for order in stale:
        transition(db, order, OrderStatus.CANCELLED, commit=False)
    db.commit()
    return len(stale)
