from pydantic import BaseModel, Field


class StartPaymentRequest(BaseModel):
    order_number: str


class RazorpayCheckoutOut(BaseModel):
    key_id: str
    razorpay_order_id: str
    amount: int = Field(description="Amount in paise")
    currency: str
    order_number: str
    name: str
    email: str
    part: int = Field(default=1, description="Which part of the order this payment is")
    parts: int = Field(default=1, description="How many payments the order needs (Razorpay limits each one)")
    order_total: int = Field(default=0, description="Whole order, in paise")


class VerifyPaymentRequest(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
