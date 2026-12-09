from datetime import date, datetime, time
from decimal import Decimal
import uuid

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.master import Flowmeter, LubricantProduct, Storage
from app.models.transaction import (
    GoodsReceipt,
    LubeIssue,
    StockMovement,
    StorageStock,
    StorageTransfer,
)


def next_document_number(
    db: Session,
    model_cls: type,
    column_attr,
    prefix: str,
    tx_date: date,
) -> str:
    """Generate sequential mining document numbers like ISS-202612-0001."""
    ym = tx_date.strftime("%Y%m")
    pattern = f"{prefix}-{ym}-%"
    latest = db.scalar(
        select(column_attr)
        .where(column_attr.like(pattern))
        .order_by(column_attr.desc())
        .limit(1)
    )
    seq = 1
    if latest:
        try:
            seq = int(str(latest).split("-")[-1]) + 1
        except (ValueError, IndexError):
            seq = (db.scalar(select(func.count(model_cls.id))) or 0) + 1
    return f"{prefix}-{ym}-{seq:04d}"


def get_or_create_stock(
    db: Session,
    storage_id: uuid.UUID,
    product_id: uuid.UUID,
) -> StorageStock:
    stock = db.scalar(
        select(StorageStock).where(
            StorageStock.storage_id == storage_id,
            StorageStock.product_id == product_id,
        )
    )
    if not stock:
        stock = StorageStock(
            storage_id=storage_id,
            product_id=product_id,
            quantity=Decimal("0.00"),
        )
        db.add(stock)
        db.flush()
    return stock


def apply_stock_delta(
    db: Session,
    *,
    movement_date: date,
    movement_time: time | None = None,
    storage_id: uuid.UUID,
    product_id: uuid.UUID,
    quantity_delta: Decimal,
    movement_type: str,
    reference_type: str,
    reference_id: uuid.UUID | None,
    reference_number: str,
    actor_id: uuid.UUID,
    flowmeter_id: uuid.UUID | None = None,
    flowmeter_start: Decimal | None = None,
    flowmeter_end: Decimal | None = None,
    notes: str | None = None,
) -> StorageStock:
    """Atomically mutate StorageStock (blocking negative balances) and append StockMovement ledger."""
    stock = get_or_create_stock(db, storage_id, product_id)
    balance_before = Decimal(stock.quantity)
    balance_after = balance_before + Decimal(quantity_delta)

    if balance_after < Decimal("0.00"):
        storage = db.get(Storage, storage_id)
        product = db.get(LubricantProduct, product_id)
        s_label = storage.code if storage else str(storage_id)
        p_label = product.code if product else str(product_id)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Insufficient stock at {s_label} for {p_label}. "
                f"Available: {balance_before:.2f}, required: {abs(quantity_delta):.2f}."
            ),
        )

    stock.quantity = balance_after
    resolved_time = movement_time or datetime.now().time().replace(second=0, microsecond=0)
    db.add(
        StockMovement(
            movement_date=movement_date,
            movement_time=resolved_time,
            storage_id=storage_id,
            product_id=product_id,
            flowmeter_id=flowmeter_id,
            movement_type=movement_type,
            reference_type=reference_type,
            reference_id=reference_id,
            reference_number=reference_number,
            quantity_delta=Decimal(quantity_delta),
            balance_before=balance_before,
            balance_after=balance_after,
            flowmeter_start=flowmeter_start,
            flowmeter_end=flowmeter_end,
            actor_id=actor_id,
            notes=notes,
        )
    )
    return stock


def validate_flowmeter_reading(
    db: Session,
    *,
    storage_id: uuid.UUID,
    flowmeter_id: uuid.UUID,
    flowmeter_start: Decimal,
    flowmeter_end: Decimal,
    notes: str | None,
) -> tuple[Flowmeter, LubricantProduct, Decimal, Decimal, Decimal]:
    """
    Validate mining standard flowmeter reading:
    - Flowmeter must exist, be active, and belong to the selected source storage.
    - flowmeter_end MUST be greater than flowmeter_start (volume > 0).
    - flowmeter_start CANNOT be less than current_reading (totalizer never runs backwards without calibration).
    - If flowmeter_start > current_reading (gap detected), operator notes are required to document the discrepancy.
    Returns (flowmeter, product, expected_start, quantity, meter_gap).
    """
    flowmeter = db.get(Flowmeter, flowmeter_id)
    if not flowmeter or not flowmeter.is_active:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Flowmeter not found or inactive.",
        )
    if flowmeter.storage_id != storage_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Selected flowmeter does not belong to the chosen source storage.",
        )

    product = db.get(LubricantProduct, flowmeter.product_id)
    if not product or not product.is_active:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The lubricant product assigned to this flowmeter is inactive.",
        )

    expected_start = Decimal(flowmeter.current_reading)
    start_val = Decimal(flowmeter_start)
    end_val = Decimal(flowmeter_end)

    if end_val <= start_val:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ending flowmeter reading must be greater than the starting reading.",
        )

    if start_val < expected_start:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Starting reading ({start_val:.2f}) cannot be lower than the last recorded reading "
                f"({expected_start:.2f}). Calibrate the meter first if it was reset."
            ),
        )

    meter_gap = start_val - expected_start
    if meter_gap > Decimal("0.00") and (not notes or len(notes.strip()) < 3):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"A meter gap of {meter_gap:.2f} {flowmeter.uom} was detected from the last reading "
                f"({expected_start:.2f}). Please add a note explaining the difference."
            ),
        )

    quantity = end_val - start_val
    return flowmeter, product, expected_start, quantity, meter_gap


def next_gr_number(db: Session, tx_date: date) -> str:
    return next_document_number(db, GoodsReceipt, GoodsReceipt.receipt_number, "GR", tx_date)


def next_issue_number(db: Session, tx_date: date) -> str:
    return next_document_number(db, LubeIssue, LubeIssue.issue_number, "ISS", tx_date)


def next_transfer_number(db: Session, tx_date: date) -> str:
    return next_document_number(db, StorageTransfer, StorageTransfer.transfer_number, "TRF", tx_date)
