from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time import utcnow
from app.db.database import Base


class Product(Base):
    __tablename__ = "products"

    id: Mapped[int] = mapped_column(primary_key=True)

    category_id: Mapped[int] = mapped_column(
        ForeignKey(
            "categories.id",
            ondelete="RESTRICT",
        ),
        nullable=False,
        index=True,
    )

    name: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )

    slug: Mapped[str] = mapped_column(
        String(280),
        unique=True,
        index=True,
        nullable=False,
    )

    description: Mapped[str | None] = mapped_column(
        Text,
        nullable=True,
    )

    price: Mapped[Decimal] = mapped_column(
        Numeric(12, 2),
        nullable=False,
    )

    # List price before discount ("M.R.P."); None when not discounted.
    mrp: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)

    # Average customer rating out of 5, and how many ratings it's based on.
    rating: Mapped[Decimal | None] = mapped_column(Numeric(2, 1), nullable=True)
    rating_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)

    # Small image for product lists; falls back to the primary image.
    thumbnail_url: Mapped[str | None] = mapped_column(String(500), nullable=True)

    stock_quantity: Mapped[int] = mapped_column(
        Integer,
        default=0,
        nullable=False,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )

    is_published: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=utcnow,
        nullable=False,
    )

    category = relationship(
        "Category",
        back_populates="products",
    )
    images = relationship(
    "ProductImage",
    back_populates="product",
    cascade="all, delete-orphan",
    )

    attribute_values = relationship(
    "ProductAttributeValue",
    back_populates="product",
    cascade="all, delete-orphan",
    )