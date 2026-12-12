from sqlalchemy import Boolean, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.database import Base


class CategoryAttributeDefinition(Base):
    __tablename__ = "category_attribute_definitions"

    category_id: Mapped[int] = mapped_column(
        ForeignKey(
            "categories.id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    attribute_definition_id: Mapped[int] = mapped_column(
        ForeignKey(
            "attribute_definitions.id",
            ondelete="CASCADE",
        ),
        primary_key=True,
    )

    is_required: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )

    category = relationship(
        "Category",
        back_populates="attribute_definitions",
    )

    attribute_definition = relationship(
        "AttributeDefinition",
        back_populates="categories",
    )