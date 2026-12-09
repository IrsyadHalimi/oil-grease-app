from datetime import date, time
from decimal import Decimal
import uuid

from sqlalchemy import Date, ForeignKey, Integer, Numeric, String, Text, Time, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base, TimestampMixin, UUIDPrimaryKeyMixin


class StorageStock(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Current live balance per Storage x Lubricant Product."""
    __tablename__ = "storage_stocks"
    __table_args__ = (
        UniqueConstraint("storage_id", "product_id", name="uq_storage_product_stock"),
    )

    storage_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("storages.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("lubricant_products.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)


class GoodsReceipt(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Warehouse Receiving (Incoming Oil & Grease from Supplier/PO)."""
    __tablename__ = "goods_receipts"

    receipt_number: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    receipt_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    receipt_time: Mapped[time] = mapped_column(Time, default=time(8, 0), nullable=False)
    # SHIFT_1 | SHIFT_2
    shift: Mapped[str] = mapped_column(String(20), default="SHIFT_1", nullable=False)

    storage_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("storages.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    supplier_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("suppliers.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("lubricant_products.id", ondelete="RESTRICT"), nullable=False, index=True
    )

    po_number: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    do_number: Mapped[str] = mapped_column(String(60), nullable=False, index=True)
    # BULK_TANKER | IBC_TOTE_1000L | DRUM_209L | PAIL_20L | PAIL_18KG
    packaging_type: Mapped[str] = mapped_column(String(40), default="DRUM_209L", nullable=False)
    package_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    total_cost: Mapped[Decimal] = mapped_column(Numeric(16, 2), default=Decimal("0.00"), nullable=False)
    batch_number: Mapped[str | None] = mapped_column(String(80), nullable=True)

    # POSTED | VOIDED
    status: Mapped[str] = mapped_column(String(20), default="POSTED", nullable=False, index=True)
    received_by_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    voided_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    void_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class LubeIssue(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Flowmeter-based Oil & Grease Issue to Heavy Equipment (Operator Lube)."""
    __tablename__ = "lube_issues"

    issue_number: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    issue_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    issue_time: Mapped[time] = mapped_column(Time, default=time(8, 0), nullable=False)
    shift: Mapped[str] = mapped_column(String(20), default="SHIFT_1", nullable=False)

    storage_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("storages.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    flowmeter_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("flowmeters.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("lubricant_products.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    equipment_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("equipments.id", ondelete="RESTRICT"), nullable=False, index=True
    )

    # ENGINE | HYDRAULIC | TRANSMISSION | FINAL_DRIVE | DIFFERENTIAL | SWING_MOTOR | GREASE_POINT | RADIATOR_COOLANT | PTO_PUMP
    compartment: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    # TOP_UP | PERIODIC_SERVICE | BREAKDOWN_REPAIR | FLUSHING
    service_type: Mapped[str] = mapped_column(String(40), default="TOP_UP", nullable=False)
    work_order_number: Mapped[str | None] = mapped_column(String(60), nullable=True, index=True)

    unit_hm: Mapped[Decimal] = mapped_column(Numeric(12, 1), default=Decimal("0.0"), nullable=False)
    unit_km: Mapped[Decimal] = mapped_column(Numeric(12, 1), default=Decimal("0.0"), nullable=False)

    expected_flowmeter_start: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    flowmeter_start: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    flowmeter_end: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    meter_gap: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)

    unit_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    total_cost: Mapped[Decimal] = mapped_column(Numeric(16, 2), default=Decimal("0.00"), nullable=False)

    operator_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    receiver_name: Mapped[str | None] = mapped_column(String(120), nullable=True)

    # POSTED | VOIDED
    status: Mapped[str] = mapped_column(String(20), default="POSTED", nullable=False, index=True)
    voided_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    void_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class StorageTransfer(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Flowmeter-based Inter-Storage Transfer (Warehouse -> Lube Bay / Lube Truck)."""
    __tablename__ = "storage_transfers"

    transfer_number: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    transfer_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    transfer_time: Mapped[time] = mapped_column(Time, default=time(8, 0), nullable=False)
    shift: Mapped[str] = mapped_column(String(20), default="SHIFT_1", nullable=False)

    source_storage_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("storages.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    destination_storage_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("storages.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    source_flowmeter_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("flowmeters.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("lubricant_products.id", ondelete="RESTRICT"), nullable=False, index=True
    )

    expected_flowmeter_start: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    flowmeter_start: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    flowmeter_end: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    meter_gap: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)

    operator_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    received_by_name: Mapped[str | None] = mapped_column(String(120), nullable=True)

    # POSTED | VOIDED
    status: Mapped[str] = mapped_column(String(20), default="POSTED", nullable=False, index=True)
    voided_by_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    void_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class StockMovement(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Immutable Stock Card / Ledger for every inventory change."""
    __tablename__ = "stock_movements"

    movement_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    movement_time: Mapped[time] = mapped_column(Time, default=time(8, 0), nullable=False)
    storage_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("storages.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("lubricant_products.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    flowmeter_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("flowmeters.id", ondelete="SET NULL"), nullable=True, index=True
    )

    # RECEIVING | ISSUE | TRANSFER_OUT | TRANSFER_IN | ADJUSTMENT | VOID_REVERSAL
    movement_type: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    reference_type: Mapped[str] = mapped_column(String(40), nullable=False)
    reference_id: Mapped[uuid.UUID | None] = mapped_column(Uuid(as_uuid=True), nullable=True)
    reference_number: Mapped[str] = mapped_column(String(50), nullable=False, index=True)

    quantity_delta: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    balance_before: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    balance_after: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)

    flowmeter_start: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    flowmeter_end: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)

    actor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
