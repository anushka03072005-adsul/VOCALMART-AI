from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.config import settings
from app.models import Cart, CartItem, Product, User
from app.schemas.cart import CartItemOut, CartOut
from app.services.catalog import PRODUCT_LOAD, to_list_item


class CartError(ValueError):
    pass


def shipping_fee_for(subtotal: Decimal) -> Decimal:
    if subtotal == 0 or subtotal >= settings.free_shipping_threshold:
        return Decimal("0.00")
    return Decimal(settings.shipping_fee).quantize(Decimal("0.01"))


def get_or_create_cart(db: Session, user: User) -> Cart:
    cart = db.scalar(
        select(Cart)
        .where(Cart.user_id == user.id)
        .options(selectinload(Cart.items).selectinload(CartItem.product).options(*PRODUCT_LOAD))
    )
    if cart is None:
        cart = Cart(user_id=user.id)
        db.add(cart)
        db.commit()
        db.refresh(cart)
    return cart


def is_purchasable(product: Product) -> bool:
    return product.is_active and product.is_published and product.stock_quantity > 0


def _get_purchasable(db: Session, product_id: int) -> Product:
    product = db.get(Product, product_id)
    if product is None or not product.is_active or not product.is_published:
        raise CartError("Product not found")
    return product


def add_item(db: Session, user: User, product_id: int, quantity: int) -> Cart:
    product = _get_purchasable(db, product_id)
    cart = get_or_create_cart(db, user)
    item = next((i for i in cart.items if i.product_id == product_id), None)
    new_qty = quantity + (item.quantity if item else 0)
    if new_qty > product.stock_quantity:
        raise CartError(f"Only {product.stock_quantity} of {product.name} in stock")
    if item:
        item.quantity = new_qty
    else:
        cart.items.append(CartItem(product_id=product_id, quantity=quantity))
    db.commit()
    return get_or_create_cart(db, user)


def update_item(db: Session, user: User, product_id: int, quantity: int) -> Cart:
    cart = get_or_create_cart(db, user)
    item = next((i for i in cart.items if i.product_id == product_id), None)
    if item is None:
        raise CartError("Item is not in your cart")
    product = _get_purchasable(db, product_id)
    if quantity > product.stock_quantity:
        raise CartError(f"Only {product.stock_quantity} of {product.name} in stock")
    item.quantity = quantity
    db.commit()
    return get_or_create_cart(db, user)


def remove_item(db: Session, user: User, product_id: int) -> Cart:
    cart = get_or_create_cart(db, user)
    item = next((i for i in cart.items if i.product_id == product_id), None)
    if item is None:
        raise CartError("Item is not in your cart")
    cart.items.remove(item)
    db.commit()
    return get_or_create_cart(db, user)


def clear_cart(db: Session, user: User) -> Cart:
    cart = get_or_create_cart(db, user)
    cart.items.clear()
    db.commit()
    return get_or_create_cart(db, user)


def to_cart_out(cart: Cart) -> CartOut:
    items = []
    subtotal = Decimal("0.00")
    for item in cart.items:
        available = is_purchasable(item.product) and item.quantity <= item.product.stock_quantity
        line_total = (item.product.price * item.quantity).quantize(Decimal("0.01"))
        if available:
            subtotal += line_total
        items.append(
            CartItemOut(
                product=to_list_item(item.product),
                quantity=item.quantity,
                line_total=line_total,
                available=available,
            )
        )
    fee = shipping_fee_for(subtotal)
    return CartOut(
        items=items,
        item_count=sum(i.quantity for i in items),
        subtotal=subtotal,
        shipping_fee=fee,
        total=subtotal + fee,
        currency=settings.currency,
    )
