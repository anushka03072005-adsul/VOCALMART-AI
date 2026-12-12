from fastapi import APIRouter, HTTPException, status

from app.api.deps import DB, CurrentUser
from app.schemas.cart import CartItemAdd, CartItemUpdate, CartOut
from app.services import cart as cart_service

router = APIRouter(prefix="/cart", tags=["cart"])


def _run(fn, *args) -> CartOut:
    try:
        return cart_service.to_cart_out(fn(*args))
    except cart_service.CartError as e:
        code = status.HTTP_404_NOT_FOUND if "not found" in str(e) or "not in" in str(e) else status.HTTP_409_CONFLICT
        raise HTTPException(code, str(e))


@router.get("", response_model=CartOut)
def get_cart(user: CurrentUser, db: DB):
    return cart_service.to_cart_out(cart_service.get_or_create_cart(db, user))


@router.post("/items", response_model=CartOut)
def add_item(payload: CartItemAdd, user: CurrentUser, db: DB):
    return _run(cart_service.add_item, db, user, payload.product_id, payload.quantity)


@router.patch("/items/{product_id}", response_model=CartOut)
def update_item(product_id: int, payload: CartItemUpdate, user: CurrentUser, db: DB):
    return _run(cart_service.update_item, db, user, product_id, payload.quantity)


@router.delete("/items/{product_id}", response_model=CartOut)
def remove_item(product_id: int, user: CurrentUser, db: DB):
    return _run(cart_service.remove_item, db, user, product_id)


@router.delete("", response_model=CartOut)
def clear_cart(user: CurrentUser, db: DB):
    return _run(cart_service.clear_cart, db, user)
