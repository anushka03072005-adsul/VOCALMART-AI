from datetime import timedelta

from app.core.security import utcnow
from app.models import Order, Product
from app.services.orders import cancel_stale_pending_orders
from tests.conftest import ADDRESS, auth_header


def _setup(client, token, catalog_data):
    h = auth_header(token)
    address = client.post("/api/users/me/addresses", headers=h, json=ADDRESS).json()
    return h, address["id"]


def test_cart_flow(client, customer, catalog_data):
    h = auth_header(customer[1])
    shoes = catalog_data["nike-running-shoes"]
    shirt = catalog_data["cotton-casual-t-shirt"]

    assert client.get("/api/cart", headers=h).json()["item_count"] == 0
    client.post("/api/cart/items", headers=h, json={"product_id": shirt.id, "quantity": 1})
    cart = client.post("/api/cart/items", headers=h, json={"product_id": shirt.id, "quantity": 1}).json()
    assert cart["items"][0]["quantity"] == 2  # merged
    assert cart["subtotal"] == "1598.00" and cart["shipping_fee"] == "0.00"

    cart = client.patch(f"/api/cart/items/{shirt.id}", headers=h, json={"quantity": 1}).json()
    assert cart["subtotal"] == "799.00" and cart["shipping_fee"] == "49.00" and cart["total"] == "848.00"

    r = client.post("/api/cart/items", headers=h, json={"product_id": shoes.id, "quantity": 50})
    assert r.status_code == 409 and "in stock" in r.json()["detail"]

    assert client.post("/api/cart/items", headers=h, json={"product_id": 999999}).status_code == 404
    assert client.delete(f"/api/cart/items/{shirt.id}", headers=h).json()["item_count"] == 0
    assert client.get("/api/cart").status_code == 401


def test_checkout_reserves_stock_and_cancel_releases(client, db, customer, catalog_data):
    h, address_id = _setup(client, customer[1], catalog_data)
    laptop = catalog_data["lenovo-laptop"]
    client.post("/api/cart/items", headers=h, json={"product_id": laptop.id, "quantity": 2})

    r = client.post("/api/orders/checkout", headers=h, json={"address_id": address_id})
    assert r.status_code == 201, r.text
    order = r.json()
    assert order["status"] == "PENDING_PAYMENT"
    assert order["total"] == "109998.00"
    assert order["shipping_address"]["city"] == "Pune"
    assert order["items"][0]["product_name"] == "Lenovo Laptop"

    db.refresh(laptop)
    assert laptop.stock_quantity == 8
    assert client.get("/api/cart", headers=h).json()["item_count"] == 0
    assert [o["order_number"] for o in client.get("/api/orders", headers=h).json()] == [order["order_number"]]

    # Product renames don't rewrite order history.
    laptop.name = "Renamed Laptop"
    db.commit()
    detail = client.get(f"/api/orders/{order['order_number']}", headers=h).json()
    assert detail["items"][0]["product_name"] == "Lenovo Laptop"

    r = client.post(f"/api/orders/{order['order_number']}/cancel", headers=h)
    assert r.json()["status"] == "CANCELLED"
    db.refresh(laptop)
    assert laptop.stock_quantity == 10


def test_checkout_rejects_empty_cart_and_foreign_address(client, customer, admin, catalog_data):
    h, address_id = _setup(client, customer[1], catalog_data)
    r = client.post("/api/orders/checkout", headers=h, json={"address_id": address_id})
    assert r.status_code == 409 and "empty" in r.json()["detail"]

    ah = auth_header(admin[1])
    client.post("/api/cart/items", headers=ah, json={"product_id": catalog_data["lenovo-laptop"].id})
    r = client.post("/api/orders/checkout", headers=ah, json={"address_id": address_id})
    assert r.status_code == 404


def test_checkout_rejects_when_stock_dropped(client, db, customer, catalog_data):
    h, address_id = _setup(client, customer[1], catalog_data)
    phone = catalog_data["samsung-galaxy-smartphone"]
    client.post("/api/cart/items", headers=h, json={"product_id": phone.id, "quantity": 5})
    phone.stock_quantity = 2  # someone else bought them
    db.commit()
    r = client.post("/api/orders/checkout", headers=h, json={"address_id": address_id})
    assert r.status_code == 409 and "Only 2" in r.json()["detail"]
    db.refresh(phone)
    assert phone.stock_quantity == 2
    assert db.query(Order).count() == 0


def test_order_isolation_and_admin_status_flow(client, customer, admin, catalog_data):
    h, address_id = _setup(client, customer[1], catalog_data)
    client.post("/api/cart/items", headers=h, json={"product_id": catalog_data["lenovo-laptop"].id})
    number = client.post("/api/orders/checkout", headers=h, json={"address_id": address_id}).json()["order_number"]

    ah = auth_header(admin[1])
    assert client.get(f"/api/orders/{number}", headers=ah).status_code == 404  # not admin's own order
    assert len(client.get("/api/admin/orders", headers=ah, params={"status": "PENDING_PAYMENT"}).json()) == 1

    # Illegal jump
    r = client.patch(f"/api/admin/orders/{number}/status", headers=ah, json={"status": "SHIPPED"})
    assert r.status_code == 409
    for s in ("PAID", "PROCESSING", "SHIPPED", "DELIVERED"):
        r = client.patch(f"/api/admin/orders/{number}/status", headers=ah, json={"status": s})
        assert r.status_code == 200 and r.json()["status"] == s
    assert client.get(f"/api/orders/{number}", headers=h).json()["paid_at"] is not None
    # Delivered orders can't be cancelled by the customer
    assert client.post(f"/api/orders/{number}/cancel", headers=h).status_code == 409


def test_stale_pending_orders_are_cancelled(client, db, customer, catalog_data):
    h, address_id = _setup(client, customer[1], catalog_data)
    laptop = catalog_data["lenovo-laptop"]
    client.post("/api/cart/items", headers=h, json={"product_id": laptop.id, "quantity": 3})
    client.post("/api/orders/checkout", headers=h, json={"address_id": address_id})
    order = db.query(Order).one()
    order.created_at = utcnow() - timedelta(hours=1)
    db.commit()

    assert cancel_stale_pending_orders(db) == 1
    db.refresh(order)
    assert order.status.value == "CANCELLED"
    assert db.get(Product, laptop.id).stock_quantity == 10


def test_cash_on_delivery_order_is_confirmed_without_payment(client, db, customer, catalog_data):
    h, address_id = _setup(client, customer[1], catalog_data)
    shirt = catalog_data["cotton-casual-t-shirt"]
    client.post("/api/cart/items", headers=h, json={"product_id": shirt.id, "quantity": 2})

    r = client.post("/api/orders/checkout", headers=h, json={"address_id": address_id, "payment_method": "COD"})
    assert r.status_code == 201, r.text
    order = r.json()
    assert order["payment_method"] == "COD"
    assert order["status"] == "PROCESSING" and order["paid_at"] is None

    # Not offered for online payment, and never expired as "unpaid".
    r = client.post("/api/payments/razorpay/order", headers=h, json={"order_number": order["order_number"]})
    assert r.status_code in (409, 503)
    db.query(Order).filter_by(order_number=order["order_number"]).update(
        {Order.created_at: utcnow() - timedelta(hours=2)}
    )
    db.commit()
    assert cancel_stale_pending_orders(db) == 0

    # The customer can still cancel until it ships, which releases the stock.
    db.refresh(shirt)
    reserved = shirt.stock_quantity
    r = client.post(f"/api/orders/{order['order_number']}/cancel", headers=h)
    assert r.json()["status"] == "CANCELLED"
    db.refresh(shirt)
    assert shirt.stock_quantity == reserved + 2


def test_online_is_the_default_payment_method(client, customer, catalog_data):
    h, address_id = _setup(client, customer[1], catalog_data)
    client.post("/api/cart/items", headers=h, json={"product_id": catalog_data["cotton-casual-t-shirt"].id})
    order = client.post("/api/orders/checkout", headers=h, json={"address_id": address_id}).json()
    assert order["payment_method"] == "ONLINE" and order["status"] == "PENDING_PAYMENT"
