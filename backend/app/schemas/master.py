from datetime import date, datetime, time
from decimal import Decimal
import uuid
from pydantic import BaseModel, Field

from app.schemas.common import BaseSchema


# ---------- Sites ----------
class SiteCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=40)
    name: str = Field(..., min_length=2, max_length=120)
    region: str | None = None


class SiteUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    region: str | None = None
    is_active: bool | None = None


class SiteOut(BaseSchema):
    id: uuid.UUID
    code: str
    name: str
    region: str | None = None
    is_active: bool


# ---------- Departments ----------
class DepartmentCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=40)
    name: str = Field(..., min_length=2, max_length=120)


class DepartmentUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    is_active: bool | None = None


class DepartmentOut(BaseSchema):
    id: uuid.UUID
    code: str
    name: str
    is_active: bool


# ---------- Suppliers ----------
class SupplierCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=40)
    name: str = Field(..., min_length=2, max_length=160)
    contact_person: str | None = None
    phone: str | None = None
    email: str | None = None
    address: str | None = None


class SupplierUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    contact_person: str | None = None
    phone: str | None = None
    email: str | None = None
    address: str | None = None
    is_active: bool | None = None


class SupplierOut(BaseSchema):
    id: uuid.UUID
    code: str
    name: str
    contact_person: str | None = None
    phone: str | None = None
    email: str | None = None
    address: str | None = None
    is_active: bool


# ---------- Lubricant Products ----------
class ProductCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=50)
    name: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=40)
    viscosity_grade: str = Field(..., min_length=1, max_length=40)
    brand: str | None = None
    uom: str = Field(default="LITER", pattern="^(LITER|KG)$")
    min_stock_level: Decimal = Field(default=Decimal("200.00"), ge=0)
    unit_price: Decimal = Field(default=Decimal("0.00"), ge=0)


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    category: str | None = None
    viscosity_grade: str | None = None
    brand: str | None = None
    uom: str | None = Field(default=None, pattern="^(LITER|KG)$")
    min_stock_level: Decimal | None = Field(default=None, ge=0)
    unit_price: Decimal | None = Field(default=None, ge=0)
    is_active: bool | None = None


class ProductOut(BaseSchema):
    id: uuid.UUID
    code: str
    name: str
    category: str
    viscosity_grade: str
    brand: str | None = None
    uom: str
    min_stock_level: Decimal
    unit_price: Decimal
    is_active: bool


# ---------- Storages / Warehouses ----------
class StorageCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=40)
    name: str = Field(..., min_length=2, max_length=140)
    site_id: uuid.UUID
    storage_type: str = Field(
        ..., pattern="^(MAIN_WAREHOUSE|LUBE_STATION|LUBE_TRUCK|SATELLITE_STORAGE)$"
    )
    capacity_liters: Decimal = Field(default=Decimal("10000.00"), gt=0)
    location_area: str | None = None


class StorageUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=140)
    site_id: uuid.UUID | None = None
    storage_type: str | None = Field(
        default=None, pattern="^(MAIN_WAREHOUSE|LUBE_STATION|LUBE_TRUCK|SATELLITE_STORAGE)$"
    )
    capacity_liters: Decimal | None = Field(default=None, gt=0)
    location_area: str | None = None
    is_active: bool | None = None


class StorageOut(BaseSchema):
    id: uuid.UUID
    code: str
    name: str
    site_id: uuid.UUID
    site_name: str | None = None
    storage_type: str
    capacity_liters: Decimal
    location_area: str | None = None
    is_active: bool


# ---------- Flowmeters ----------
class FlowmeterCreate(BaseModel):
    code: str = Field(..., min_length=2, max_length=50)
    name: str = Field(..., min_length=2, max_length=160)
    storage_id: uuid.UUID
    product_id: uuid.UUID
    serial_number: str | None = None
    current_reading: Decimal = Field(default=Decimal("0.00"), ge=0)
    last_calibrated_at: date | None = None


class FlowmeterUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=160)
    serial_number: str | None = None
    last_calibrated_at: date | None = None
    is_active: bool | None = None


class FlowmeterCalibrateRequest(BaseModel):
    new_reading: Decimal = Field(..., ge=0)
    calibration_date: date
    calibration_time: time | None = None
    notes: str = Field(..., min_length=3, max_length=255)


class FlowmeterRelocateRequest(BaseModel):
    target_storage_id: uuid.UUID
    target_product_id: uuid.UUID | None = None
    effective_date: date
    effective_time: time | None = None
    new_reading: Decimal | None = Field(default=None, ge=0)
    reason: str = Field(..., min_length=3, max_length=255)


class FlowmeterSwapRequest(BaseModel):
    flowmeter_a_id: uuid.UUID
    flowmeter_b_id: uuid.UUID
    swap_products: bool = False
    effective_date: date
    effective_time: time | None = None
    reading_a: Decimal | None = Field(default=None, ge=0)
    reading_b: Decimal | None = Field(default=None, ge=0)
    reason: str = Field(..., min_length=3, max_length=255)


class FlowmeterSwapOut(BaseModel):
    flowmeter_a: "FlowmeterOut"
    flowmeter_b: "FlowmeterOut"
    message: str


class FlowmeterHistoryOut(BaseSchema):
    id: uuid.UUID
    flowmeter_id: uuid.UUID
    flowmeter_code: str | None = None
    flowmeter_name: str | None = None
    counterpart_flowmeter_id: uuid.UUID | None = None
    counterpart_flowmeter_code: str | None = None
    event_type: str
    event_date: date
    event_time: time
    from_storage_id: uuid.UUID
    from_storage_code: str | None = None
    from_storage_name: str | None = None
    to_storage_id: uuid.UUID
    to_storage_code: str | None = None
    to_storage_name: str | None = None
    from_product_id: uuid.UUID
    from_product_code: str | None = None
    to_product_id: uuid.UUID
    to_product_code: str | None = None
    reading_before: Decimal
    reading_after: Decimal
    actor_id: uuid.UUID
    actor_name: str | None = None
    reason: str
    created_at: datetime


class FlowmeterOut(BaseSchema):
    id: uuid.UUID
    code: str
    name: str
    storage_id: uuid.UUID
    storage_code: str | None = None
    storage_name: str | None = None
    storage_type: str | None = None
    product_id: uuid.UUID
    product_code: str | None = None
    product_name: str | None = None
    product_category: str | None = None
    serial_number: str | None = None
    current_reading: Decimal
    current_stock: Decimal = Decimal("0.00")
    uom: str
    last_calibrated_at: date | None = None
    is_active: bool


# ---------- Heavy Equipment ----------
class EquipmentCreate(BaseModel):
    unit_code: str = Field(..., min_length=2, max_length=40)
    unit_type: str = Field(..., min_length=2, max_length=40)
    brand_model: str = Field(..., min_length=2, max_length=140)
    site_id: uuid.UUID
    last_hm: Decimal = Field(default=Decimal("0.0"), ge=0)
    last_km: Decimal = Field(default=Decimal("0.0"), ge=0)


class EquipmentUpdate(BaseModel):
    unit_type: str | None = None
    brand_model: str | None = None
    site_id: uuid.UUID | None = None
    last_hm: Decimal | None = Field(default=None, ge=0)
    last_km: Decimal | None = Field(default=None, ge=0)
    is_active: bool | None = None


class EquipmentOut(BaseSchema):
    id: uuid.UUID
    unit_code: str
    unit_type: str
    brand_model: str
    site_id: uuid.UUID
    site_name: str | None = None
    last_hm: Decimal
    last_km: Decimal
    is_active: bool
