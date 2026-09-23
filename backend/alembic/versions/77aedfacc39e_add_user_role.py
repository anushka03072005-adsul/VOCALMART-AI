"""add user role

Revision ID: 77aedfacc39e
Revises: 061f243cb40b
Create Date: 2026-09-23 13:10:22.396513

"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = "77aedfacc39e"
down_revision: Union[str, Sequence[str], None] = "061f243cb40b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


user_role_enum = sa.Enum(
    "CUSTOMER",
    "ADMIN",
    name="user_role",
)


def upgrade() -> None:
    """Upgrade schema."""

    user_role_enum.create(op.get_bind(), checkfirst=True)

    op.add_column(
        "users",
        sa.Column(
            "role",
            user_role_enum,
            nullable=False,
            server_default="CUSTOMER",
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""

    op.drop_column("users", "role")
    user_role_enum.drop(op.get_bind(), checkfirst=True)