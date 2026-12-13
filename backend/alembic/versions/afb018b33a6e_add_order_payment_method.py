"""add order payment method

Revision ID: afb018b33a6e
Revises: 8fd077fbfa2f
Create Date: 2026-12-12 22:25:31.244132

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'afb018b33a6e'
down_revision: Union[str, Sequence[str], None] = '8fd077fbfa2f'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Record how each order is paid: online (Razorpay) or cash on delivery."""
    payment_method = postgresql.ENUM("ONLINE", "COD", name="payment_method")
    payment_method.create(op.get_bind(), checkfirst=True)
    op.add_column(
        "orders",
        sa.Column(
            "payment_method",
            postgresql.ENUM("ONLINE", "COD", name="payment_method", create_type=False),
            server_default="ONLINE",
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("orders", "payment_method")
    postgresql.ENUM(name="payment_method").drop(op.get_bind(), checkfirst=True)
