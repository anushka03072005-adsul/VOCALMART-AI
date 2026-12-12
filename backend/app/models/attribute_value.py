from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time import utcnow
from app.db.database import Base


class AttributeValue(Base):
    __tablename__ = "attribute_values"
    __table_args__ = (
        UniqueConstraint(
            "attribute_definition_id",
            "slug",
            name="uq_attribute_value_definition_slug",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    attribute_definition_id: Mapped[int] = mapped_column(
        ForeignKey(
            "attribute_definitions.id",
            ondelete="CASCADE",
        ),
        nullable=False,
        index=True,
    )

    value: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )

    slug: Mapped[str] = mapped_column(
        String(120),
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=utcnow,
        nullable=False,
    )

    attribute_definition = relationship(
        "AttributeDefinition",
        back_populates="values",
    )

    product_attributes = relationship(
    "ProductAttributeValue",
    back_populates="attribute_value",
    cascade="all, delete-orphan",
    )