from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict

from app.models.order import OrderStatus, PaymentMethod
from app.models.payment import PaymentStatus


class CheckoutRequest(BaseModel):
    address_id: int
    payment_method: PaymentMethod = PaymentMethod.ONLINE


class OrderItemOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    product_id: int | None
    product_name: str
    product_slug: str
    unit_price: Decimal
    quantity: int
    line_total: Decimal


class PaymentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    provider: str
    provider_order_id: str
    provider_payment_id: str | None
    amount: Decimal
    status: PaymentStatus
    failure_reason: str | None
    created_at: datetime


class OrderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    order_number: str
    status: OrderStatus
    payment_method: PaymentMethod
    subtotal: Decimal
    shipping_fee: Decimal
    total: Decimal
    currency: str
    shipping_address: dict
    created_at: datetime
    paid_at: datetime | None
    cancelled_at: datetime | None
    items: list[OrderItemOut]
    payments: list[PaymentOut] = []


class OrderStatusUpdate(BaseModel):
    status: OrderStatus
