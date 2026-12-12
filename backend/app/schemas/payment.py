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


class VerifyPaymentRequest(BaseModel):
    razorpay_order_id: str
    razorpay_payment_id: str
    razorpay_signature: str
