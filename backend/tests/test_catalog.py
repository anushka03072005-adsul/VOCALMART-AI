from tests.conftest import auth_header


def test_category_tree_and_detail(client, catalog_data):
    slugs = {c["slug"] for c in client.get("/api/categories").json()}
    assert {"clothing", "shoes", "electronics"} <= slugs

    detail = client.get("/api/categories/electronics").json()
    attrs = {a["attribute"]["slug"]: a["is_required"] for a in detail["attributes"]}
    assert attrs == {"brand": True, "color": False, "ram": False, "storage": False}


def test_list_and_text_search(client, catalog_data):
    page = client.get("/api/products").json()
    assert page["total"] == 4

    page = client.get("/api/products", params={"q": "laptop"}).json()
    assert [p["slug"] for p in page["items"]] == ["lenovo-laptop"]

    # Matches attribute values and category names too.
    assert client.get("/api/products", params={"q": "samsung"}).json()["total"] == 1
    assert client.get("/api/products", params={"q": "shoes"}).json()["total"] == 1


def test_attribute_filters_and_facets(client, catalog_data):
    page = client.get("/api/products", params={"category": "electronics", "attr": "ram:16"}).json()
    assert [p["slug"] for p in page["items"]] == ["lenovo-laptop"]

    # OR within an attribute
    page = client.get("/api/products", params={"attr": "ram:8,16"}).json()
    assert page["total"] == 2

    # AND across attributes
    page = client.get("/api/products", params=[("attr", "ram:8,16"), ("attr", "brand:lenovo")]).json()
    assert page["total"] == 1

    page = client.get("/api/products", params={"category": "electronics"}).json()
    brand = next(f for f in page["facets"] if f["slug"] == "brand")
    assert {v["slug"]: v["count"] for v in brand["values"]} == {"lenovo": 1, "samsung": 1}


def test_price_filter_sort_and_pagination(client, catalog_data):
    page = client.get("/api/products", params={"max_price": 3000, "sort": "price_asc"}).json()
    assert [p["slug"] for p in page["items"]] == ["cotton-casual-t-shirt", "nike-running-shoes"]

    page = client.get("/api/products", params={"page_size": 3, "page": 2, "sort": "price_desc"}).json()
    assert page["pages"] == 2 and len(page["items"]) == 1
    assert page["items"][0]["slug"] == "cotton-casual-t-shirt"


def test_bad_filters(client, catalog_data):
    assert client.get("/api/products", params={"attr": "nonsense"}).status_code == 400
    assert client.get("/api/products", params={"category": "nope"}).status_code == 400
    assert client.get("/api/products", params={"sort": "random"}).status_code == 422


def test_product_detail_has_accessible_description(client, catalog_data):
    p = client.get("/api/products/lenovo-laptop").json()
    assert p["primary_image"]["is_primary"] is True
    assert {a["attribute_slug"]: a["value_slug"] for a in p["attributes"]} == {
        "brand": "lenovo", "ram": "16", "storage": "512", "color": "grey",
    }
    text = p["accessible_description"]
    assert "54,999 rupees" in text and "Brand: Lenovo." in text and "₹" not in text


def test_unpublished_hidden_from_public(client, db, catalog_data):
    catalog_data["lenovo-laptop"].is_published = False
    db.commit()
    assert client.get("/api/products/lenovo-laptop").status_code == 404
    assert client.get("/api/products").json()["total"] == 3


def test_admin_product_lifecycle(client, admin, customer, catalog_data):
    _, token = admin
    h = auth_header(token)
    electronics = client.get("/api/categories/electronics").json()["id"]

    # Customers cannot use admin endpoints.
    assert client.post("/api/admin/products", headers=auth_header(customer[1]), json={}).status_code == 403

    # Required attribute (brand) missing -> cannot publish.
    body = {"category_id": electronics, "name": "Apple iPhone", "price": "79999", "stock_quantity": 5,
            "is_published": True, "attributes": {"ram": "8"}}
    r = client.post("/api/admin/products", headers=h, json=body)
    assert r.status_code == 400 and "brand" in r.json()["detail"]

    # Attribute from another category is rejected.
    r = client.post("/api/admin/products", headers=h, json={**body, "attributes": {"brand": "apple", "size": "m"}})
    assert r.status_code == 400

    r = client.post("/api/admin/products", headers=h, json={**body, "attributes": {"brand": "apple", "ram": "8"}})
    assert r.status_code == 201, r.text
    product = r.json()
    assert product["slug"] == "apple-iphone"

    # Same name gets a unique slug.
    r = client.post("/api/admin/products", headers=h, json={**body, "attributes": {"brand": "apple"}})
    assert r.json()["slug"] == "apple-iphone-2"

    r = client.patch(f"/api/admin/products/{product['id']}", headers=h, json={"price": "74999"})
    assert r.json()["price"] == "74999.00"

    r = client.post(f"/api/admin/products/{product['id']}/images", headers=h,
                    json={"image_url": "https://example.com/a.png"})
    assert r.status_code == 201 and r.json()["is_primary"] is True

    # Upload without Cloudinary credentials -> clear 503.
    r = client.post(f"/api/admin/products/{product['id']}/images/upload", headers=h,
                    files={"file": ("a.png", b"\x89PNG....", "image/png")})
    assert r.status_code == 503

    assert client.delete(f"/api/admin/products/{product['id']}", headers=h).status_code == 204
    assert client.get("/api/products/apple-iphone").status_code == 404


def test_admin_category_and_attribute_management(client, admin, catalog_data):
    h = auth_header(admin[1])
    parent = client.get("/api/categories/clothing").json()["id"]
    r = client.post("/api/admin/categories", headers=h, json={"name": "Men's Shirts", "parent_id": parent})
    assert r.status_code == 201 and r.json()["slug"] == "men-s-shirts"
    child_id = r.json()["id"]

    # Products in subcategories are found when filtering by parent.
    client.put(f"/api/admin/categories/{child_id}/attributes", headers=h,
               json=[{"attribute_slug": "size", "is_required": True}])
    created = client.post("/api/admin/products", headers=h, json={
        "category_id": child_id, "name": "Oxford Shirt", "price": "1299",
        "stock_quantity": 3, "is_published": True, "attributes": {"size": "l"},
    })
    assert created.status_code == 201, created.text
    slugs = [p["slug"] for p in client.get("/api/products", params={"category": "clothing"}).json()["items"]]
    assert "oxford-shirt" in slugs

    # Cycle prevention
    r = client.patch(f"/api/admin/categories/{parent}", headers=h, json={"parent_id": child_id})
    assert r.status_code == 400

    ram = next(a for a in client.get("/api/admin/attributes", headers=h).json() if a["slug"] == "ram")
    assert client.post(f"/api/admin/attributes/{ram['id']}/values", headers=h, json={"value": "lots"}).status_code == 400
    assert client.post(f"/api/admin/attributes/{ram['id']}/values", headers=h, json={"value": "32"}).status_code == 201
    assert client.post(f"/api/admin/attributes/{ram['id']}/values", headers=h, json={"value": "32"}).status_code == 409
