from datetime import date, datetime, time
from decimal import Decimal
import uuid
from pydantic import BaseModel, Field

from app.schemas.common import BaseSchema


class VoidRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=255)


# ---------- Warehouse Receiving (GR) ----------
class GoodsReceiptCreate(BaseModel):
    receipt_date: date
    receipt_time: time | None = None
    shift: str = Field(default="SHIFT_1", pattern="^(SHIFT_1|SHIFT_2)$")
    storage_id: uuid.UUID
    supplier_id: uuid.UUID
    product_id: uuid.UUID
    po_number: str = Field(..., min_length=2, max_length=60)
    do_number: str = Field(..., min_length=2, max_length=60)
    packaging_type: str = Field(
        default="DRUM_209L",
        pattern="^(BULK_TANKER|IBC_TOTE_1000L|DRUM_209L|PAIL_20L|PAIL_18KG)$",
    )
    package_count: int = Field(default=1, ge=1)
    quantity: Decimal = Field(..., gt=0)
    unit_price: Decimal | None = Field(default=None, ge=0)
    batch_number: str | None = None
    notes: str | None = None


class GoodsReceiptOut(BaseSchema):
    id: uuid.UUID
    receipt_number: str
    receipt_date: date
    receipt_time: time
    shift: str
    storage_id: uuid.UUID
    storage_code: str | None = None
    storage_name: str | None = None
    supplier_id: uuid.UUID
    supplier_name: str | None = None
    product_id: uuid.UUID
    product_code: str | None = None
    product_name: str | None = None
    uom: str | None = None
    po_number: str
    do_number: str
    packaging_type: str
    package_count: int
    quantity: Decimal
    unit_price: Decimal
    total_cost: Decimal
    batch_number: str | None = None
    status: str
    received_by_id: uuid.UUID
    received_by_name: str | None = None
    void_reason: str | None = None
    notes: str | None = None
    created_at: datetime


# ---------- Flowmeter Lube Issue ----------
class LubeIssueCreate(BaseModel):
    issue_date: date
    issue_time: time | None = None
    shift: str = Field(default="SHIFT_1", pattern="^(SHIFT_1|SHIFT_2)$")
    storage_id: uuid.UUID
    flowmeter_id: uuid.UUID
    equipment_id: uuid.UUID
    compartment: str = Field(
        ...,
        pattern="^(ENGINE|HYDRAULIC|TRANSMISSION|FINAL_DRIVE|DIFFERENTIAL|SWING_MOTOR|GREASE_POINT|RADIATOR_COOLANT|PTO_PUMP)$",
    )
    service_type: str = Field(
        default="TOP_UP",
        pattern="^(TOP_UP|PERIODIC_SERVICE|BREAKDOWN_REPAIR|FLUSHING)$",
    )
    work_order_number: str | None = None
    unit_hm: Decimal = Field(default=Decimal("0.0"), ge=0)
    unit_km: Decimal = Field(default=Decimal("0.0"), ge=0)
    flowmeter_start: Decimal = Field(..., ge=0)
    flowmeter_end: Decimal = Field(..., gt=0)
    receiver_name: str | None = None
    notes: str | None = None


class LubeIssueOut(BaseSchema):
    id: uuid.UUID
    issue_number: str
    issue_date: date
    issue_time: time
    shift: str
    storage_id: uuid.UUID
    storage_code: str | None = None
    storage_name: str | None = None
    flowmeter_id: uuid.UUID
    flowmeter_code: str | None = None
    flowmeter_name: str | None = None
    product_id: uuid.UUID
    product_code: str | None = None
    product_name: str | None = None
    uom: str | None = None
    equipment_id: uuid.UUID
    equipment_code: str | None = None
    equipment_type: str | None = None
    equipment_model: str | None = None
    compartment: str
    service_type: str
    work_order_number: str | None = None
    unit_hm: Decimal
    unit_km: Decimal
    expected_flowmeter_start: Decimal
    flowmeter_start: Decimal
    flowmeter_end: Decimal
    quantity: Decimal
    meter_gap: Decimal
    unit_price: Decimal
    total_cost: Decimal
    operator_id: uuid.UUID
    operator_name: str | None = None
    receiver_name: str | None = None
    status: str
    void_reason: str | None = None
    notes: str | None = None
    created_at: datetime


# ---------- Flowmeter Inter-Storage Transfer ----------
class StorageTransferCreate(BaseModel):
    transfer_date: date
    transfer_time: time | None = None
    shift: str = Field(default="SHIFT_1", pattern="^(SHIFT_1|SHIFT_2)$")
    source_storage_id: uuid.UUID
    destination_storage_id: uuid.UUID
    source_flowmeter_id: uuid.UUID
    flowmeter_start: Decimal = Field(..., ge=0)
    flowmeter_end: Decimal = Field(..., gt=0)
    received_by_name: str | None = None
    notes: str | None = None


class StorageTransferOut(BaseSchema):
    id: uuid.UUID
    transfer_number: str
    transfer_date: date
    transfer_time: time
    shift: str
    source_storage_id: uuid.UUID
    source_storage_code: str | None = None
    source_storage_name: str | None = None
    destination_storage_id: uuid.UUID
    destination_storage_code: str | None = None
    destination_storage_name: str | None = None
    source_flowmeter_id: uuid.UUID
    source_flowmeter_code: str | None = None
    source_flowmeter_name: str | None = None
    product_id: uuid.UUID
    product_code: str | None = None
    product_name: str | None = None
    uom: str | None = None
    expected_flowmeter_start: Decimal
    flowmeter_start: Decimal
    flowmeter_end: Decimal
    quantity: Decimal
    meter_gap: Decimal
    operator_id: uuid.UUID
    operator_name: str | None = None
    received_by_name: str | None = None
    status: str
    void_reason: str | None = None
    notes: str | None = None
    created_at: datetime


# ---------- Inventory Stock & Movements ----------
class StorageStockOut(BaseSchema):
    id: uuid.UUID
    storage_id: uuid.UUID
    storage_code: str | None = None
    storage_name: str | None = None
    storage_type: str | None = None
    site_name: str | None = None
    product_id: uuid.UUID
    product_code: str | None = None
    product_name: str | None = None
    product_category: str | None = None
    viscosity_grade: str | None = None
    uom: str | None = None
    quantity: Decimal
    min_stock_level: Decimal
    unit_price: Decimal
    stock_value: Decimal
    is_low_stock: bool


class StockAdjustmentCreate(BaseModel):
    adjustment_date: date
    adjustment_time: time | None = None
    storage_id: uuid.UUID
    product_id: uuid.UUID
    actual_quantity: Decimal = Field(..., ge=0)
    notes: str = Field(..., min_length=3, max_length=255)


class StockMovementOut(BaseSchema):
    id: uuid.UUID
    movement_date: date
    movement_time: time
    storage_id: uuid.UUID
    storage_code: str | None = None
    storage_name: str | None = None
    product_id: uuid.UUID
    product_code: str | None = None
    product_name: str | None = None
    uom: str | None = None
    flowmeter_id: uuid.UUID | None = None
    flowmeter_code: str | None = None
    movement_type: str
    reference_type: str
    reference_number: str
    quantity_delta: Decimal
    balance_before: Decimal
    balance_after: Decimal
    flowmeter_start: Decimal | None = None
    flowmeter_end: Decimal | None = None
    actor_id: uuid.UUID
    actor_name: str | None = None
    notes: str | None = None
    created_at: datetime
