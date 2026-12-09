"""Add flowmeter_histories table for dynamic field relocation and swap tracking.

Revision ID: 0002_flowmeter_history
Revises: 0001_initial
Create Date: 2026-12-09
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0002_flowmeter_history"
down_revision: Union[str, Sequence[str], None] = "0001_initial"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "flowmeter_histories" not in inspector.get_table_names():
        op.create_table(
            "flowmeter_histories",
            sa.Column("id", sa.Uuid(as_uuid=True), primary_key=True, nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column(
                "flowmeter_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("flowmeters.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column(
                "counterpart_flowmeter_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("flowmeters.id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("event_type", sa.String(length=30), nullable=False),
            sa.Column("event_date", sa.Date(), nullable=False),
            sa.Column(
                "from_storage_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("storages.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column(
                "to_storage_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("storages.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column(
                "from_product_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("lubricant_products.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column(
                "to_product_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("lubricant_products.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column("reading_before", sa.Numeric(14, 2), nullable=False),
            sa.Column("reading_after", sa.Numeric(14, 2), nullable=False),
            sa.Column(
                "actor_id",
                sa.Uuid(as_uuid=True),
                sa.ForeignKey("users.id", ondelete="RESTRICT"),
                nullable=False,
            ),
            sa.Column("reason", sa.String(length=255), nullable=False),
        )
        op.create_index("ix_flowmeter_histories_flowmeter_id", "flowmeter_histories", ["flowmeter_id"])
        op.create_index("ix_flowmeter_histories_event_type", "flowmeter_histories", ["event_type"])
        op.create_index("ix_flowmeter_histories_event_date", "flowmeter_histories", ["event_date"])


def downgrade() -> None:
    op.drop_index("ix_flowmeter_histories_event_date", table_name="flowmeter_histories")
    op.drop_index("ix_flowmeter_histories_event_type", table_name="flowmeter_histories")
    op.drop_index("ix_flowmeter_histories_flowmeter_id", table_name="flowmeter_histories")
    op.drop_table("flowmeter_histories")
