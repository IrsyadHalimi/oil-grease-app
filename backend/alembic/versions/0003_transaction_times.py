"""Add transaction time columns to all operational tables.

Revision ID: 0003_transaction_times
Revises: 0002_flowmeter_history
Create Date: 2026-12-09
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "0003_transaction_times"
down_revision: Union[str, Sequence[str], None] = "0002_flowmeter_history"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES_AND_COLUMNS = [
    ("goods_receipts", "receipt_time"),
    ("lube_issues", "issue_time"),
    ("storage_transfers", "transfer_time"),
    ("stock_movements", "movement_time"),
    ("flowmeter_histories", "event_time"),
]


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    for table_name, col_name in TABLES_AND_COLUMNS:
        if table_name not in existing_tables:
            continue
        existing_cols = {c["name"] for c in inspector.get_columns(table_name)}
        if col_name not in existing_cols:
            op.add_column(
                table_name,
                sa.Column(col_name, sa.Time(), nullable=True),
            )
            op.execute(
                sa.text(
                    f"UPDATE {table_name} SET {col_name} = COALESCE(CAST(created_at AS TIME), TIME '08:00:00') "
                    f"WHERE {col_name} IS NULL"
                )
            )
            op.alter_column(table_name, col_name, existing_type=sa.Time(), nullable=False)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    for table_name, col_name in reversed(TABLES_AND_COLUMNS):
        if table_name not in existing_tables:
            continue
        existing_cols = {c["name"] for c in inspector.get_columns(table_name)}
        if col_name in existing_cols:
            op.drop_column(table_name, col_name)
