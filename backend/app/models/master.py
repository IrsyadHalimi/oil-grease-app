from datetime import date, time
from decimal import Decimal
import uuid

from sqlalchemy import Boolean, Date, ForeignKey, Numeric, String, Time, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.db.session import Base, TimestampMixin, UUIDPrimaryKeyMixin


class Site(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "sites"

    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    region: Mapped[str | None] = mapped_column(String(120), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Department(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "departments"

    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Supplier(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "suppliers"

    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    contact_person: Mapped[str | None] = mapped_column(String(120), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(40), nullable=True)
    email: Mapped[str | None] = mapped_column(String(160), nullable=True)
    address: Mapped[str | None] = mapped_column(String(255), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class LubricantProduct(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "lubricant_products"

    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    # ENGINE_OIL | HYDRAULIC_OIL | TRANSMISSION_OIL | FINAL_DRIVE_OIL | GEAR_OIL | GREASE | COOLANT
    category: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    viscosity_grade: Mapped[str] = mapped_column(String(40), nullable=False)
    brand: Mapped[str | None] = mapped_column(String(80), nullable=True)
    # LITER | KG
    uom: Mapped[str] = mapped_column(String(20), default="LITER", nullable=False)
    min_stock_level: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("200.00"), nullable=False)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Storage(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "storages"

    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(140), nullable=False)
    site_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    # MAIN_WAREHOUSE | LUBE_STATION | LUBE_TRUCK | SATELLITE_STORAGE
    storage_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    capacity_liters: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("10000.00"), nullable=False)
    location_area: Mapped[str | None] = mapped_column(String(160), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Flowmeter(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Dedicated flowmeter / dispenser totalizer per Storage + Lubricant Product."""
    __tablename__ = "flowmeters"

    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    storage_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("storages.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("lubricant_products.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    serial_number: Mapped[str | None] = mapped_column(String(80), nullable=True)
    current_reading: Mapped[Decimal] = mapped_column(Numeric(14, 2), default=Decimal("0.00"), nullable=False)
    uom: Mapped[str] = mapped_column(String(20), default="LITER", nullable=False)
    last_calibrated_at: Mapped[date | None] = mapped_column(Date, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class FlowmeterHistory(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Audit trail for dynamic field changes: Relocate, Swap between storages, Product change, Calibration."""
    __tablename__ = "flowmeter_histories"

    flowmeter_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("flowmeters.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    counterpart_flowmeter_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("flowmeters.id", ondelete="SET NULL"), nullable=True
    )
    # RELOCATE | SWAP | CALIBRATE | PRODUCT_CHANGE
    event_type: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    event_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    event_time: Mapped[time] = mapped_column(Time, default=time(8, 0), nullable=False)

    from_storage_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("storages.id", ondelete="RESTRICT"), nullable=False
    )
    to_storage_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("storages.id", ondelete="RESTRICT"), nullable=False
    )
    from_product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("lubricant_products.id", ondelete="RESTRICT"), nullable=False
    )
    to_product_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("lubricant_products.id", ondelete="RESTRICT"), nullable=False
    )

    reading_before: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    reading_after: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)

    actor_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="RESTRICT"), nullable=False
    )
    reason: Mapped[str] = mapped_column(String(255), nullable=False)


class Equipment(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """Mining Heavy Equipment / Fleet Unit receiving Oil & Grease."""
    __tablename__ = "equipments"

    unit_code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False, index=True)
    # EXCAVATOR | DUMP_TRUCK | BULLDOZER | MOTOR_GRADER | WHEEL_LOADER | LUBE_TRUCK | SUPPORT
    unit_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    brand_model: Mapped[str] = mapped_column(String(140), nullable=False)
    site_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("sites.id", ondelete="RESTRICT"), nullable=False, index=True
    )
    last_hm: Mapped[Decimal] = mapped_column(Numeric(12, 1), default=Decimal("0.0"), nullable=False)
    last_km: Mapped[Decimal] = mapped_column(Numeric(12, 1), default=Decimal("0.0"), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
