"""add product mrp, rating and thumbnail

Revision ID: c3a91e5d7f20
Revises: afb018b33a6e
Create Date: 2026-12-13
"""

import sqlalchemy as sa

from alembic import op

revision = "c3a91e5d7f20"
down_revision = "afb018b33a6e"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("products", sa.Column("mrp", sa.Numeric(12, 2), nullable=True))
    op.add_column("products", sa.Column("rating", sa.Numeric(2, 1), nullable=True))
    op.add_column("products", sa.Column("rating_count", sa.Integer(), server_default="0", nullable=False))
    op.add_column("products", sa.Column("thumbnail_url", sa.String(length=500), nullable=True))


def downgrade() -> None:
    op.drop_column("products", "thumbnail_url")
    op.drop_column("products", "rating_count")
    op.drop_column("products", "rating")
    op.drop_column("products", "mrp")
