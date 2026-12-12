from sqlalchemy import select

from app.db.database import SessionLocal
from app.models import (
    AttributeDefinition,
    AttributeValue,
    Category,
    Product,
    ProductAttributeValue,
    ProductImage,
)


PRODUCTS = [
    {
        "category_slug": "shoes",
        "name": "Nike Running Shoes",
        "slug": "nike-running-shoes",
        "description": (
            "Lightweight running shoes with a breathable mesh upper "
            "designed for everyday running and walking."
        ),
        "price": 2999.00,
        "stock_quantity": 20,
    },
    {
        "category_slug": "clothing",
        "name": "Cotton Casual T-Shirt",
        "slug": "cotton-casual-t-shirt",
        "description": (
            "Comfortable cotton casual t-shirt suitable for everyday wear."
        ),
        "price": 799.00,
        "stock_quantity": 50,
    },
    {
        "category_slug": "electronics",
        "name": "Samsung Galaxy Smartphone",
        "slug": "samsung-galaxy-smartphone",
        "description": (
            "Modern smartphone with a large display, powerful processor "
            "and ample storage for everyday use."
        ),
        "price": 24999.00,
        "stock_quantity": 15,
    },
    {
        "category_slug": "electronics",
        "name": "Lenovo Laptop",
        "slug": "lenovo-laptop",
        "description": (
            "Productivity laptop suitable for programming, office work "
            "and everyday computing."
        ),
        "price": 54999.00,
        "stock_quantity": 10,
    },
]


# product slug -> {attribute slug: value slug}
PRODUCT_ATTRIBUTES = {
    "nike-running-shoes": {"color": "black", "size": "l", "material": "mesh"},
    "cotton-casual-t-shirt": {"color": "white", "size": "m", "material": "cotton"},
    "samsung-galaxy-smartphone": {"brand": "samsung", "ram": "8", "storage": "128"},
    "lenovo-laptop": {"brand": "lenovo", "ram": "16", "storage": "512"},
}

PLACEHOLDER_IMAGE = "https://placehold.co/800x800/png?text={text}"


def seed_products(db):
    for data in PRODUCTS:
        category = db.scalar(
            select(Category).where(
                Category.slug == data["category_slug"]
            )
        )

        if not category:
            print(
                f"Skipping {data['name']}: "
                f"category '{data['category_slug']}' not found."
            )
            continue

        existing = db.scalar(
            select(Product).where(
                Product.slug == data["slug"]
            )
        )

        if existing:
            continue

        product = Product(
            category_id=category.id,
            name=data["name"],
            slug=data["slug"],
            description=data["description"],
            price=data["price"],
            stock_quantity=data["stock_quantity"],
            is_active=True,
            is_published=True,
        )

        db.add(product)

    db.commit()


def seed_product_attributes(db):
    for product_slug, attributes in PRODUCT_ATTRIBUTES.items():
        product = db.scalar(select(Product).where(Product.slug == product_slug))
        if not product:
            continue

        for attribute_slug, value_slug in attributes.items():
            value = db.scalar(
                select(AttributeValue)
                .join(AttributeDefinition)
                .where(
                    AttributeDefinition.slug == attribute_slug,
                    AttributeValue.slug == value_slug,
                )
            )
            if not value:
                print(f"Skipping {attribute_slug}={value_slug}: value not found.")
                continue

            existing = db.scalar(
                select(ProductAttributeValue).where(
                    ProductAttributeValue.product_id == product.id,
                    ProductAttributeValue.attribute_value_id == value.id,
                )
            )
            if not existing:
                db.add(
                    ProductAttributeValue(
                        product_id=product.id,
                        attribute_value_id=value.id,
                    )
                )

    db.commit()


def seed_product_images(db):
    for data in PRODUCTS:
        product = db.scalar(select(Product).where(Product.slug == data["slug"]))
        if not product or product.images:
            continue

        db.add(
            ProductImage(
                product_id=product.id,
                image_url=PLACEHOLDER_IMAGE.format(
                    text=data["name"].replace(" ", "+")
                ),
                alt_text=data["name"],
                display_order=0,
                is_primary=True,
            )
        )

    db.commit()


def main():
    db = SessionLocal()

    try:
        seed_products(db)
        seed_product_attributes(db)
        seed_product_images(db)
        print("Product seed completed successfully.")
    finally:
        db.close()


if __name__ == "__main__":
    main()