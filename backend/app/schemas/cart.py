from decimal import Decimal

from pydantic import BaseModel, Field

from app.schemas.catalog import ProductListItem


class CartItemAdd(BaseModel):
    product_id: int
    quantity: int = Field(default=1, ge=1, le=100)


class CartItemUpdate(BaseModel):
    quantity: int = Field(ge=1, le=100)


class CartItemOut(BaseModel):
    product: ProductListItem
    quantity: int
    line_total: Decimal
    available: bool


class CartOut(BaseModel):
    items: list[CartItemOut]
    item_count: int
    subtotal: Decimal
    shipping_fee: Decimal
    total: Decimal
    currency: str
