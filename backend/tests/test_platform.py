import pytest

from app.core.config import Settings, settings
from app.tasks import cancel_stale_orders, enqueue, index_product_embedding


def test_health_and_readiness(client):
    assert client.get("/health").json() == {"status": "ok"}
    r = client.get("/health/ready")
    assert r.status_code == 200
    assert r.json()["checks"]["database"] == "ok"


def test_security_headers_and_request_id(client):
    r = client.get("/health", headers={"X-Request-ID": "abc123"})
    assert r.headers["X-Request-ID"] == "abc123"
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    assert "microphone=(self)" in r.headers["Permissions-Policy"]
    assert client.get("/health").headers["X-Request-ID"]  # generated when absent


def test_login_is_rate_limited(client, monkeypatch):
    from app.core import rate_limit

    monkeypatch.setattr(settings, "auth_rate_limit", 3)
    # Freeze the clock so the requests can't straddle a window boundary.
    monkeypatch.setattr(rate_limit.time, "time", lambda: 1_700_000_000.0)
    body = {"email": "nobody@example.com", "password": "wrong-password"}
    codes = [client.post("/api/auth/login", json=body).status_code for _ in range(4)]
    assert codes == [401, 401, 401, 429]
    r = client.post("/api/auth/login", json=body)
    assert r.headers["Retry-After"] == "60"

    # Limits are per client IP.
    r = client.post("/api/auth/login", json=body, headers={"X-Forwarded-For": "203.0.113.9"})
    assert r.status_code == 401


def test_production_settings_are_validated():
    unsafe = Settings(environment="production")
    problems = unsafe.production_problems()
    assert any("SESSION_COOKIE_SECURE" in p for p in problems)
    assert any("development password" in p for p in problems)
    safe = Settings(
        environment="production",
        session_cookie_secure=True,
        database_url="postgresql+psycopg://app:s3cret@db/app",
        cors_origins="https://vocamart.example",
    )
    assert safe.production_problems() == []


def test_enqueue_is_disabled_in_tests():
    assert enqueue(index_product_embedding, 1) is False


def test_cancel_stale_orders_task_runs(monkeypatch, db):
    # Run the task body directly against the test session.
    import app.tasks as tasks

    class _Ctx:
        def __enter__(self):
            return db

        def __exit__(self, *a):
            return False

    monkeypatch.setattr(tasks, "SessionLocal", lambda: _Ctx())
    assert cancel_stale_orders.run() == 0


def test_missing_ml_packages_give_503(client, monkeypatch):
    import app.services.voice as voice

    def boom(*a, **k):
        raise ModuleNotFoundError("No module named 'torch'", name="torch")

    monkeypatch.setattr(voice, "process_command", boom)
    monkeypatch.setattr("app.api.routes.voice.process_command", boom)
    r = client.post("/api/voice/text", json={"text": "help"})
    assert r.status_code == 503
    assert "aren't installed" in r.json()["detail"]
