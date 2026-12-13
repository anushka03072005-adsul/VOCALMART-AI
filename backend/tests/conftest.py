import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core import rate_limit
from app.core.config import settings
from app.db.database import Base
from app.db.session import get_db
from app.main import app
from app.models import User, UserRole
from app.services.auth import create_session, register_user

# Never queue Celery jobs from tests, and keep rate limits in memory.
settings.enqueue_tasks = False
rate_limit.set_store(rate_limit.memory_store)


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    rate_limit.memory_store.clear()
    yield


TEST_DATABASE_URL = os.environ.get(
    "TEST_DATABASE_URL",
    make_url(settings.database_url).set(database="vocamart_test").render_as_string(
        hide_password=False
    ),
)


def _ensure_database(url: str) -> None:
    target = make_url(url)
    admin = create_engine(target.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        exists = conn.scalar(
            text("SELECT 1 FROM pg_database WHERE datname = :n"), {"n": target.database}
        )
        if not exists:
            conn.execute(text(f'CREATE DATABASE "{target.database}"'))
    admin.dispose()


@pytest.fixture(scope="session")
def engine():
    _ensure_database(TEST_DATABASE_URL)
    eng = create_engine(TEST_DATABASE_URL)
    with eng.begin() as conn:
        conn.execute(text("CREATE EXTENSION IF NOT EXISTS vector"))
    Base.metadata.drop_all(eng)
    Base.metadata.create_all(eng)
    yield eng
    eng.dispose()


@pytest.fixture()
def db(engine):
    connection = engine.connect()
    transaction = connection.begin()
    session = Session(bind=connection, join_transaction_mode="create_savepoint")
    try:
        yield session
    finally:
        session.close()
        transaction.rollback()
        connection.close()


@pytest.fixture()
def client(db):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()


def _make_user(db, email: str, role: UserRole) -> tuple[User, str]:
    user = register_user(db, email, "password123", "Test User", role=role)
    token, _ = create_session(db, user)
    return user, token


@pytest.fixture()
def customer(db) -> tuple[User, str]:
    return _make_user(db, "customer@example.com", UserRole.CUSTOMER)


@pytest.fixture()
def admin(db) -> tuple[User, str]:
    return _make_user(db, "admin@example.com", UserRole.ADMIN)


def auth_header(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


TEST_PRODUCTS = {"nike-running-shoes", "cotton-casual-t-shirt", "samsung-galaxy-smartphone", "lenovo-laptop"}


@pytest.fixture()
def catalog_data(db):
    from app.db.seed.catalog import (
        seed_attribute_definitions,
        seed_attribute_values,
        seed_categories,
        seed_category_attributes,
    )
    from app.core.text import slugify
    from app.db.seed.catalog_data import PRODUCTS
    from app.db.seed.products import seed_product_attributes, seed_product_images, seed_products

    # A small, fixed catalog, so tests don't change when the demo catalog grows.
    products = [p for p in PRODUCTS if slugify(p[1]) in TEST_PRODUCTS]

    seed_categories(db)
    seed_attribute_definitions(db)
    seed_category_attributes(db)
    seed_attribute_values(db)
    seed_products(db, products)
    seed_product_attributes(db, products)
    seed_product_images(db, products)
    from app.models import Product

    return {p.slug: p for p in db.query(Product).all()}


ADDRESS = {
    "label": "Home",
    "full_name": "Test User",
    "phone": "9999999999",
    "address_line1": "1 MG Road",
    "city": "Pune",
    "state": "Maharashtra",
    "postal_code": "411001",
}
