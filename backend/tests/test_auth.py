from datetime import timedelta

from app.core.security import hash_token, utcnow
from app.models import Session
from tests.conftest import auth_header

ADDRESS = {
    "label": "Home",
    "full_name": "Test User",
    "phone": "9999999999",
    "address_line1": "1 MG Road",
    "city": "Pune",
    "state": "Maharashtra",
    "postal_code": "411001",
}


def test_register_login_me_logout(client, db):
    r = client.post(
        "/api/auth/register",
        json={"email": "New@Example.com", "password": "password123", "full_name": "New"},
    )
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["email"] == "new@example.com"
    assert body["user"]["role"] == "CUSTOMER"
    assert "vocamart_session" in r.cookies

    # Stored hash, not the raw token.
    stored = db.query(Session).one()
    assert stored.token_hash == hash_token(body["access_token"])
    assert stored.token_hash != body["access_token"]

    r = client.post("/api/auth/login", json={"email": "new@example.com", "password": "password123"})
    assert r.status_code == 200
    token = r.json()["access_token"]

    assert client.get("/api/auth/me", headers=auth_header(token)).json()["email"] == "new@example.com"
    assert client.post("/api/auth/logout", headers=auth_header(token)).status_code == 204
    assert client.get("/api/auth/me", headers=auth_header(token)).status_code == 401


def test_cookie_auth(client):
    client.post(
        "/api/auth/register",
        json={"email": "c@example.com", "password": "password123", "full_name": "C"},
    )
    # TestClient keeps cookies between requests.
    assert client.get("/api/auth/me").status_code == 200


def test_duplicate_email_rejected(client, customer):
    r = client.post(
        "/api/auth/register",
        json={"email": "CUSTOMER@example.com", "password": "password123", "full_name": "X"},
    )
    assert r.status_code == 409


def test_wrong_password_and_unknown_email(client, customer):
    for email in ("customer@example.com", "nobody@example.com"):
        r = client.post("/api/auth/login", json={"email": email, "password": "wrong-password"})
        assert r.status_code == 401
        assert r.json()["detail"] == "Incorrect email or password"


def test_short_password_rejected(client):
    r = client.post(
        "/api/auth/register", json={"email": "s@example.com", "password": "short", "full_name": "S"}
    )
    assert r.status_code == 422


def test_expired_session_rejected(client, db, customer):
    user, token = customer
    session = db.query(Session).filter_by(user_id=user.id).one()
    session.expires_at = utcnow() - timedelta(seconds=1)
    db.commit()
    assert client.get("/api/auth/me", headers=auth_header(token)).status_code == 401


def test_inactive_user_rejected(client, db, customer):
    user, token = customer
    user.is_active = False
    db.commit()
    assert client.get("/api/auth/me", headers=auth_header(token)).status_code == 401


def test_password_change_revokes_other_sessions(client, customer):
    _, token = customer
    other = client.post(
        "/api/auth/login", json={"email": "customer@example.com", "password": "password123"}
    ).json()["access_token"]
    r = client.post(
        "/api/users/me/password",
        headers=auth_header(token),
        json={"current_password": "password123", "new_password": "newpassword456"},
    )
    assert r.status_code == 204
    assert client.get("/api/auth/me", headers=auth_header(token)).status_code == 200
    assert client.get("/api/auth/me", headers=auth_header(other)).status_code == 401


def test_addresses_crud_and_default_handling(client, customer, admin):
    _, token = customer
    h = auth_header(token)
    first = client.post("/api/users/me/addresses", headers=h, json=ADDRESS).json()
    assert first["is_default"] is True  # first address becomes default

    second = client.post(
        "/api/users/me/addresses", headers=h, json={**ADDRESS, "label": "Work", "is_default": True}
    ).json()
    listed = client.get("/api/users/me/addresses", headers=h).json()
    assert [a["id"] for a in listed if a["is_default"]] == [second["id"]]

    r = client.patch(f"/api/users/me/addresses/{first['id']}", headers=h, json={"city": "Mumbai"})
    assert r.json()["city"] == "Mumbai"

    # Another user cannot see or touch these addresses.
    _, admin_token = admin
    assert client.delete(
        f"/api/users/me/addresses/{first['id']}", headers=auth_header(admin_token)
    ).status_code == 404

    assert client.delete(f"/api/users/me/addresses/{second['id']}", headers=h).status_code == 204
    listed = client.get("/api/users/me/addresses", headers=h).json()
    assert len(listed) == 1 and listed[0]["is_default"] is True
