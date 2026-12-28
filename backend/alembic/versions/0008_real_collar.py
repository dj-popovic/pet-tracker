"""How a real collar names itself.

Revision ID: 0008
Revises: 0007
"""

import sqlalchemy as sa

from alembic import op

revision = "0008"
down_revision = "0007"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("devices", sa.Column("tracker_id", sa.String(length=20), nullable=True))
    op.create_unique_constraint(op.f("uq_devices_tracker_id"), "devices", ["tracker_id"])
    op.create_check_constraint(
        op.f("ck_devices_tracker_id_format"), "devices", "tracker_id ~ '^[A-Za-z0-9]{4,20}$'"
    )


def downgrade() -> None:
    op.drop_column("devices", "tracker_id")
