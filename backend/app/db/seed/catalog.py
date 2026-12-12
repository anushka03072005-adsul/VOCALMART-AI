from sqlalchemy import select

from app.db.database import SessionLocal
from app.models import (
    AttributeDataType,
    AttributeDefinition,
    AttributeValue,
    Category,
)
from app.models.category_attribute_definition import CategoryAttributeDefinition


def seed_categories(db):
    categories = [
        {
            "name": "Clothing",
            "slug": "clothing",
            "description": "Clothing and apparel products",
        },
        {
            "name": "Shoes",
            "slug": "shoes",
            "description": "Footwear and shoes",
        },
        {
            "name": "Electronics",
            "slug": "electronics",
            "description": "Electronic devices and accessories",
        },
    ]

    for data in categories:
        existing = db.scalar(
            select(Category).where(Category.slug == data["slug"])
        )

        if not existing:
            db.add(Category(**data))

    db.commit()


def seed_attribute_definitions(db):
    attributes = [
        {
            "name": "Color",
            "slug": "color",
            "data_type": AttributeDataType.TEXT,
            "description": "Primary product color",
        },
        {
            "name": "Size",
            "slug": "size",
            "data_type": AttributeDataType.TEXT,
            "description": "Product size",
        },
        {
            "name": "Material",
            "slug": "material",
            "data_type": AttributeDataType.TEXT,
            "description": "Primary product material",
        },
        {
            "name": "Brand",
            "slug": "brand",
            "data_type": AttributeDataType.TEXT,
            "description": "Product brand",
        },
        {
            "name": "RAM",
            "slug": "ram",
            "data_type": AttributeDataType.NUMBER,
            "description": "RAM capacity in GB",
        },
        {
            "name": "Storage",
            "slug": "storage",
            "data_type": AttributeDataType.NUMBER,
            "description": "Storage capacity in GB",
        },
    ]

    for data in attributes:
        existing = db.scalar(
            select(AttributeDefinition).where(
                AttributeDefinition.slug == data["slug"]
            )
        )

        if not existing:
            db.add(AttributeDefinition(**data))

    db.commit()

def seed_category_attributes(db):
    category_attributes = {
        "clothing": [
            ("color", False),
            ("size", True),
            ("material", False),
        ],
        "shoes": [
            ("color", False),
            ("size", True),
            ("material", False),
        ],
        "electronics": [
            ("brand", True),
            ("ram", False),
            ("storage", False),
        ],
    }

    for category_slug, attributes in category_attributes.items():
        category = db.scalar(
            select(Category).where(Category.slug == category_slug)
        )

        if not category:
            continue

        for attribute_slug, is_required in attributes:
            attribute = db.scalar(
                select(AttributeDefinition).where(
                    AttributeDefinition.slug == attribute_slug
                )
            )

            if not attribute:
                continue

            existing = db.scalar(
                select(CategoryAttributeDefinition).where(
                    CategoryAttributeDefinition.category_id == category.id,
                    CategoryAttributeDefinition.attribute_definition_id
                    == attribute.id,
                )
            )

            if not existing:
                db.add(
                    CategoryAttributeDefinition(
                        category_id=category.id,
                        attribute_definition_id=attribute.id,
                        is_required=is_required,
                    )
                )

    db.commit()

def seed_attribute_values(db):
    attribute_values = {
        "color": ["Black", "White", "Blue", "Red"],
        "size": ["S", "M", "L", "XL"],
        "material": ["Cotton", "Leather", "Mesh"],
        "brand": ["Samsung", "Apple", "Lenovo"],
        "ram": ["4", "8", "16"],
        "storage": ["128", "256", "512"],
    }

    for attribute_slug, values in attribute_values.items():
        attribute = db.scalar(
            select(AttributeDefinition).where(
                AttributeDefinition.slug == attribute_slug
            )
        )

        if not attribute:
            continue

        for value in values:
            value_slug = value.lower().replace(" ", "-")

            existing = db.scalar(
                select(AttributeValue).where(
                    AttributeValue.attribute_definition_id == attribute.id,
                    AttributeValue.slug == value_slug,
                )
            )

            if not existing:
                db.add(
                    AttributeValue(
                        attribute_definition_id=attribute.id,
                        value=value,
                        slug=value_slug,
                    )
                )

    db.commit()

def main():
    db = SessionLocal()

    try:
        seed_categories(db)
        seed_attribute_definitions(db)
        seed_category_attributes(db)
        seed_attribute_values(db)
        print("Catalog seed completed successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    main()