"""Seed the store catalog: about 180 products with real photos.

The data is a snapshot of the DummyJSON demo catalog (store_products.json),
priced in rupees. Photos are served from DummyJSON's CDN.

    python -m app.db.seed.store            # add or update the store catalog
    python -m app.db.seed.store --replace  # also hide every other product
    python -m app.db.seed.store --if-empty # only when there are no products yet (first deploy)

Hidden products are unpublished, not deleted, because orders may refer to them.
"""

import json
import sys
from decimal import Decimal
from pathlib import Path

from sqlalchemy import select

from app.core.text import slugify
from app.db.database import SessionLocal
from app.models import (
    AttributeDefinition,
    AttributeValue,
    Category,
    Product,
    ProductAttributeValue,
    ProductImage,
)
from app.models.category_attribute_definition import CategoryAttributeDefinition

DATA = Path(__file__).with_name("store_products.json")


def load() -> dict:
    return json.loads(DATA.read_text(encoding="utf-8"))


def _category(db, slug: str, name: str, description: str | None, parent: Category | None) -> Category:
    cat = db.scalar(select(Category).where(Category.slug == slug))
    if cat is None:
        cat = Category(slug=slug, name=name, description=description)
        db.add(cat)
    cat.name = name
    cat.is_active = True
    if description:
        cat.description = description
    cat.parent_id = parent.id if parent else None
    db.flush()
    return cat


def _brand_attribute(db) -> AttributeDefinition | None:
    return db.scalar(select(AttributeDefinition).where(AttributeDefinition.slug == "brand"))


def _brand_value(db, brand_attr: AttributeDefinition, brand: str) -> AttributeValue:
    slug = slugify(brand)
    value = db.scalar(
        select(AttributeValue).where(
            AttributeValue.attribute_definition_id == brand_attr.id, AttributeValue.slug == slug
        )
    )
    if value is None:
        value = AttributeValue(attribute_definition_id=brand_attr.id, value=brand, slug=slug)
        db.add(value)
        db.flush()
    return value


def seed_store(db, replace: bool = False) -> tuple[int, int]:
    data = load()
    parents = {slug: _category(db, slug, name, desc, None) for slug, name, desc in data["parents"]}
    children = {slug: _category(db, slug, name, None, parents[parent]) for slug, name, parent in data["children"]}

    brand_attr = _brand_attribute(db)
    if brand_attr is not None:
        for cat in parents.values():
            linked = db.scalar(
                select(CategoryAttributeDefinition).where(
                    CategoryAttributeDefinition.category_id == cat.id,
                    CategoryAttributeDefinition.attribute_definition_id == brand_attr.id,
                )
            )
            if linked is None:
                db.add(CategoryAttributeDefinition(category_id=cat.id, attribute_definition_id=brand_attr.id, is_required=False))

    created = 0
    keep: set[str] = set()
    for item in data["products"]:
        keep.add(item["slug"])
        product = db.scalar(select(Product).where(Product.slug == item["slug"]))
        if product is None:
            product = Product(slug=item["slug"], name=item["name"], price=Decimal(item["price"]), category_id=0)
            db.add(product)
            created += 1
        product.name = item["name"]
        product.category_id = children[item["category"]].id
        product.description = item["description"]
        product.price = Decimal(item["price"])
        product.mrp = Decimal(item["mrp"]) if item["mrp"] else None
        product.rating = Decimal(str(item["rating"])) if item["rating"] else None
        product.rating_count = item["rating_count"]
        product.thumbnail_url = item["thumbnail"]
        product.stock_quantity = item["stock"]
        product.is_active = True
        product.is_published = True
        db.flush()

        urls = item["images"] or [item["thumbnail"]]
        if [i.image_url for i in sorted(product.images, key=lambda i: i.display_order)] != urls:
            for old in list(product.images):
                db.delete(old)
            db.flush()
            for n, url in enumerate(urls):
                alt = item["name"] if n == 0 else f"{item['name']}, view {n + 1}"
                db.add(ProductImage(product_id=product.id, image_url=url, alt_text=alt, display_order=n, is_primary=n == 0))

        if brand_attr is not None and item.get("brand"):
            value = _brand_value(db, brand_attr, item["brand"])
            if not any(pav.attribute_value_id == value.id for pav in product.attribute_values):
                db.add(ProductAttributeValue(product_id=product.id, attribute_value_id=value.id))

    hidden = 0
    if replace:
        for product in db.scalars(select(Product).where(Product.is_published.is_(True))):
            if product.slug not in keep:
                product.is_published = False
                hidden += 1
        store_slugs = set(parents) | set(children)
        for cat in db.scalars(select(Category).where(Category.is_active.is_(True))):
            if cat.slug not in store_slugs:
                cat.is_active = False
    db.commit()
    return created, hidden


def main() -> None:
    replace = "--replace" in sys.argv
    with SessionLocal() as db:
        if "--if-empty" in sys.argv and db.scalar(select(Product.id).limit(1)) is not None:
            print("Store catalog: products already present, nothing to do.")
            return
        created, hidden = seed_store(db, replace=replace)
        print(f"Store catalog: {created} new products, {len(load()['products'])} in the store, {hidden} older products hidden.")


if __name__ == "__main__":
    main()
