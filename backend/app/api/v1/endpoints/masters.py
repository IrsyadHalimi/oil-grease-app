from datetime import datetime
from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import PaginationParams, get_current_user, get_pagination, require_permission
from app.db.session import get_db
from app.models.master import (
    Department,
    Equipment,
    Flowmeter,
    FlowmeterHistory,
    LubricantProduct,
    Site,
    Storage,
    Supplier,
)
from app.models.rbac import User
from app.models.transaction import StorageStock
from app.schemas.common import PaginatedResponse
from app.schemas.master import (
    DepartmentCreate,
    DepartmentOut,
    DepartmentUpdate,
    EquipmentCreate,
    EquipmentOut,
    EquipmentUpdate,
    FlowmeterCalibrateRequest,
    FlowmeterCreate,
    FlowmeterHistoryOut,
    FlowmeterOut,
    FlowmeterRelocateRequest,
    FlowmeterSwapOut,
    FlowmeterSwapRequest,
    FlowmeterUpdate,
    ProductCreate,
    ProductOut,
    ProductUpdate,
    SiteCreate,
    SiteOut,
    SiteUpdate,
    StorageCreate,
    StorageOut,
    StorageUpdate,
    SupplierCreate,
    SupplierOut,
    SupplierUpdate,
)
from app.services.pagination import paginate_select

router = APIRouter(prefix="/masters", tags=["Master Data"])


def _serialize_storage(db: Session, st: Storage) -> StorageOut:
    site = db.get(Site, st.site_id)
    return StorageOut(
        id=st.id,
        code=st.code,
        name=st.name,
        site_id=st.site_id,
        site_name=site.name if site else None,
        storage_type=st.storage_type,
        capacity_liters=st.capacity_liters,
        location_area=st.location_area,
        is_active=st.is_active,
    )


def _serialize_flowmeter(db: Session, fm: Flowmeter) -> FlowmeterOut:
    st = db.get(Storage, fm.storage_id)
    prod = db.get(LubricantProduct, fm.product_id)
    stock = db.scalar(
        select(StorageStock).where(
            StorageStock.storage_id == fm.storage_id,
            StorageStock.product_id == fm.product_id,
        )
    )
    return FlowmeterOut(
        id=fm.id,
        code=fm.code,
        name=fm.name,
        storage_id=fm.storage_id,
        storage_code=st.code if st else None,
        storage_name=st.name if st else None,
        storage_type=st.storage_type if st else None,
        product_id=fm.product_id,
        product_code=prod.code if prod else None,
        product_name=prod.name if prod else None,
        product_category=prod.category if prod else None,
        serial_number=fm.serial_number,
        current_reading=fm.current_reading,
        current_stock=stock.quantity if stock else Decimal("0.00"),
        uom=fm.uom,
        last_calibrated_at=fm.last_calibrated_at,
        is_active=fm.is_active,
    )


def _serialize_flowmeter_history(db: Session, h: FlowmeterHistory) -> FlowmeterHistoryOut:
    fm = db.get(Flowmeter, h.flowmeter_id)
    cp = db.get(Flowmeter, h.counterpart_flowmeter_id) if h.counterpart_flowmeter_id else None
    src_st = db.get(Storage, h.from_storage_id)
    dst_st = db.get(Storage, h.to_storage_id)
    src_pr = db.get(LubricantProduct, h.from_product_id)
    dst_pr = db.get(LubricantProduct, h.to_product_id)
    actor = db.get(User, h.actor_id)
    return FlowmeterHistoryOut(
        id=h.id,
        flowmeter_id=h.flowmeter_id,
        flowmeter_code=fm.code if fm else None,
        flowmeter_name=fm.name if fm else None,
        counterpart_flowmeter_id=h.counterpart_flowmeter_id,
        counterpart_flowmeter_code=cp.code if cp else None,
        event_type=h.event_type,
        event_date=h.event_date,
        event_time=h.event_time,
        from_storage_id=h.from_storage_id,
        from_storage_code=src_st.code if src_st else None,
        from_storage_name=src_st.name if src_st else None,
        to_storage_id=h.to_storage_id,
        to_storage_code=dst_st.code if dst_st else None,
        to_storage_name=dst_st.name if dst_st else None,
        from_product_id=h.from_product_id,
        from_product_code=src_pr.code if src_pr else None,
        to_product_id=h.to_product_id,
        to_product_code=dst_pr.code if dst_pr else None,
        reading_before=h.reading_before,
        reading_after=h.reading_after,
        actor_id=h.actor_id,
        actor_name=actor.full_name if actor else None,
        reason=h.reason,
        created_at=h.created_at,
    )


def _serialize_equipment(db: Session, eq: Equipment) -> EquipmentOut:
    site = db.get(Site, eq.site_id)
    return EquipmentOut(
        id=eq.id,
        unit_code=eq.unit_code,
        unit_type=eq.unit_type,
        brand_model=eq.brand_model,
        site_id=eq.site_id,
        site_name=site.name if site else None,
        last_hm=eq.last_hm,
        last_km=eq.last_km,
        is_active=eq.is_active,
    )


# ==================== SITES ====================
@router.get("/sites", response_model=PaginatedResponse[SiteOut])
def list_sites(
    search: str | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Site).order_by(Site.name)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(or_(Site.code.ilike(like), Site.name.ilike(like)))
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [SiteOut.model_validate(r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/sites", response_model=SiteOut, status_code=status.HTTP_201_CREATED)
def create_site(
    payload: SiteCreate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = Site(code=payload.code.strip().upper(), name=payload.name.strip(), region=payload.region)
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return SiteOut.model_validate(obj)


@router.patch("/sites/{site_id}", response_model=SiteOut)
def update_site(
    site_id: uuid.UUID,
    payload: SiteUpdate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = db.get(Site, site_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Site not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    db.commit()
    db.refresh(obj)
    return SiteOut.model_validate(obj)


# ==================== DEPARTMENTS ====================
@router.get("/departments", response_model=PaginatedResponse[DepartmentOut])
def list_departments(
    search: str | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Department).order_by(Department.name)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(or_(Department.code.ilike(like), Department.name.ilike(like)))
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [DepartmentOut.model_validate(r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/departments", response_model=DepartmentOut, status_code=status.HTTP_201_CREATED)
def create_department(
    payload: DepartmentCreate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = Department(code=payload.code.strip().upper(), name=payload.name.strip())
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return DepartmentOut.model_validate(obj)


@router.patch("/departments/{dept_id}", response_model=DepartmentOut)
def update_department(
    dept_id: uuid.UUID,
    payload: DepartmentUpdate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = db.get(Department, dept_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Department not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    db.commit()
    db.refresh(obj)
    return DepartmentOut.model_validate(obj)


# ==================== SUPPLIERS ====================
@router.get("/suppliers", response_model=PaginatedResponse[SupplierOut])
def list_suppliers(
    search: str | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Supplier).order_by(Supplier.name)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(or_(Supplier.code.ilike(like), Supplier.name.ilike(like)))
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [SupplierOut.model_validate(r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/suppliers", response_model=SupplierOut, status_code=status.HTTP_201_CREATED)
def create_supplier(
    payload: SupplierCreate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = Supplier(
        code=payload.code.strip().upper(),
        name=payload.name.strip(),
        contact_person=payload.contact_person,
        phone=payload.phone,
        email=payload.email,
        address=payload.address,
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return SupplierOut.model_validate(obj)


@router.patch("/suppliers/{supplier_id}", response_model=SupplierOut)
def update_supplier(
    supplier_id: uuid.UUID,
    payload: SupplierUpdate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = db.get(Supplier, supplier_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Supplier not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    db.commit()
    db.refresh(obj)
    return SupplierOut.model_validate(obj)


# ==================== LUBRICANT PRODUCTS ====================
@router.get("/products", response_model=PaginatedResponse[ProductOut])
def list_products(
    search: str | None = Query(None),
    category: str | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(LubricantProduct).order_by(LubricantProduct.category, LubricantProduct.code)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                LubricantProduct.code.ilike(like),
                LubricantProduct.name.ilike(like),
                LubricantProduct.viscosity_grade.ilike(like),
            )
        )
    if category:
        stmt = stmt.where(LubricantProduct.category == category)
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [ProductOut.model_validate(r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/products", response_model=ProductOut, status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = LubricantProduct(
        code=payload.code.strip().upper(),
        name=payload.name.strip(),
        category=payload.category.strip().upper(),
        viscosity_grade=payload.viscosity_grade.strip(),
        brand=payload.brand,
        uom=payload.uom,
        min_stock_level=payload.min_stock_level,
        unit_price=payload.unit_price,
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return ProductOut.model_validate(obj)


@router.patch("/products/{product_id}", response_model=ProductOut)
def update_product(
    product_id: uuid.UUID,
    payload: ProductUpdate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = db.get(LubricantProduct, product_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Product not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    db.commit()
    db.refresh(obj)
    return ProductOut.model_validate(obj)


# ==================== STORAGES / WAREHOUSES ====================
@router.get("/storages", response_model=PaginatedResponse[StorageOut])
def list_storages(
    search: str | None = Query(None),
    site_id: uuid.UUID | None = Query(None),
    storage_type: str | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Storage).order_by(Storage.storage_type, Storage.code)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(or_(Storage.code.ilike(like), Storage.name.ilike(like)))
    if site_id:
        stmt = stmt.where(Storage.site_id == site_id)
    if storage_type:
        stmt = stmt.where(Storage.storage_type == storage_type)
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_storage(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/storages", response_model=StorageOut, status_code=status.HTTP_201_CREATED)
def create_storage(
    payload: StorageCreate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    if not db.get(Site, payload.site_id):
        raise HTTPException(status_code=400, detail="Invalid site_id")
    obj = Storage(
        code=payload.code.strip().upper(),
        name=payload.name.strip(),
        site_id=payload.site_id,
        storage_type=payload.storage_type,
        capacity_liters=payload.capacity_liters,
        location_area=payload.location_area,
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return _serialize_storage(db, obj)


@router.patch("/storages/{storage_id}", response_model=StorageOut)
def update_storage(
    storage_id: uuid.UUID,
    payload: StorageUpdate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = db.get(Storage, storage_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Storage not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    db.commit()
    db.refresh(obj)
    return _serialize_storage(db, obj)


# ==================== FLOWMETERS ====================
@router.get("/flowmeters", response_model=PaginatedResponse[FlowmeterOut])
def list_flowmeters(
    search: str | None = Query(None),
    storage_id: uuid.UUID | None = Query(None),
    product_id: uuid.UUID | None = Query(None),
    active_only: bool = Query(False),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Flowmeter).order_by(Flowmeter.code)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Flowmeter.code.ilike(like),
                Flowmeter.name.ilike(like),
                Flowmeter.serial_number.ilike(like),
            )
        )
    if storage_id:
        stmt = stmt.where(Flowmeter.storage_id == storage_id)
    if product_id:
        stmt = stmt.where(Flowmeter.product_id == product_id)
    if active_only:
        stmt = stmt.where(Flowmeter.is_active.is_(True))
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_flowmeter(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/flowmeters", response_model=FlowmeterOut, status_code=status.HTTP_201_CREATED)
def create_flowmeter(
    payload: FlowmeterCreate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    if not db.get(Storage, payload.storage_id):
        raise HTTPException(status_code=400, detail="Invalid storage_id")
    product = db.get(LubricantProduct, payload.product_id)
    if not product:
        raise HTTPException(status_code=400, detail="Invalid product_id")
    obj = Flowmeter(
        code=payload.code.strip().upper(),
        name=payload.name.strip(),
        storage_id=payload.storage_id,
        product_id=payload.product_id,
        serial_number=payload.serial_number,
        current_reading=payload.current_reading,
        uom=product.uom,
        last_calibrated_at=payload.last_calibrated_at,
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return _serialize_flowmeter(db, obj)


@router.get("/flowmeters/history", response_model=PaginatedResponse[FlowmeterHistoryOut])
def list_flowmeter_history(
    flowmeter_id: uuid.UUID | None = Query(None),
    storage_id: uuid.UUID | None = Query(None),
    event_type: str | None = Query(None),
    search: str | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(FlowmeterHistory).order_by(
        FlowmeterHistory.event_date.desc(),
        FlowmeterHistory.event_time.desc(),
        FlowmeterHistory.created_at.desc(),
    )
    if flowmeter_id:
        stmt = stmt.where(FlowmeterHistory.flowmeter_id == flowmeter_id)
    if storage_id:
        stmt = stmt.where(
            or_(
                FlowmeterHistory.from_storage_id == storage_id,
                FlowmeterHistory.to_storage_id == storage_id,
            )
        )
    if event_type:
        stmt = stmt.where(FlowmeterHistory.event_type == event_type)
    if search:
        like = f"%{search.strip()}%"
        fm_ids = select(Flowmeter.id).where(or_(Flowmeter.code.ilike(like), Flowmeter.name.ilike(like)))
        stmt = stmt.where(
            or_(
                FlowmeterHistory.reason.ilike(like),
                FlowmeterHistory.flowmeter_id.in_(fm_ids),
            )
        )
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_flowmeter_history(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/flowmeters/swap", response_model=FlowmeterSwapOut)
def swap_flowmeters(
    payload: FlowmeterSwapRequest,
    current_user: User = Depends(require_permission("flowmeter:relocate")),
    db: Session = Depends(get_db),
):
    """Atomically swap two flowmeters between two different storages in the field."""
    if payload.flowmeter_a_id == payload.flowmeter_b_id:
        raise HTTPException(status_code=400, detail="Please select two different flowmeters to swap.")

    fm_a = db.get(Flowmeter, payload.flowmeter_a_id)
    fm_b = db.get(Flowmeter, payload.flowmeter_b_id)
    if not fm_a or not fm_a.is_active or not fm_b or not fm_b.is_active:
        raise HTTPException(status_code=404, detail="One or both flowmeters were not found or are inactive.")

    if fm_a.storage_id == fm_b.storage_id:
        raise HTTPException(
            status_code=400,
            detail="Both flowmeters belong to the same storage. Swaps are only allowed between different storages.",
        )

    old_st_a, old_st_b = fm_a.storage_id, fm_b.storage_id
    old_pr_a, old_pr_b = fm_a.product_id, fm_b.product_id
    old_read_a, old_read_b = Decimal(fm_a.current_reading), Decimal(fm_b.current_reading)

    new_read_a = Decimal(payload.reading_a) if payload.reading_a is not None else old_read_a
    new_read_b = Decimal(payload.reading_b) if payload.reading_b is not None else old_read_b

    # Swap storages
    fm_a.storage_id = old_st_b
    fm_b.storage_id = old_st_a
    fm_a.current_reading = new_read_a
    fm_b.current_reading = new_read_b

    # Optionally swap product bindings to match destination tank product
    if payload.swap_products and old_pr_a != old_pr_b:
        pr_a = db.get(LubricantProduct, old_pr_a)
        pr_b = db.get(LubricantProduct, old_pr_b)
        fm_a.product_id = old_pr_b
        fm_b.product_id = old_pr_a
        if pr_b:
            fm_a.uom = pr_b.uom
        if pr_a:
            fm_b.uom = pr_a.uom

    ev_time = payload.effective_time or datetime.now().time().replace(second=0, microsecond=0)
    db.add(
        FlowmeterHistory(
            flowmeter_id=fm_a.id,
            counterpart_flowmeter_id=fm_b.id,
            event_type="SWAP",
            event_date=payload.effective_date,
            event_time=ev_time,
            from_storage_id=old_st_a,
            to_storage_id=fm_a.storage_id,
            from_product_id=old_pr_a,
            to_product_id=fm_a.product_id,
            reading_before=old_read_a,
            reading_after=new_read_a,
            actor_id=current_user.id,
            reason=payload.reason.strip(),
        )
    )
    db.add(
        FlowmeterHistory(
            flowmeter_id=fm_b.id,
            counterpart_flowmeter_id=fm_a.id,
            event_type="SWAP",
            event_date=payload.effective_date,
            event_time=ev_time,
            from_storage_id=old_st_b,
            to_storage_id=fm_b.storage_id,
            from_product_id=old_pr_b,
            to_product_id=fm_b.product_id,
            reading_before=old_read_b,
            reading_after=new_read_b,
            actor_id=current_user.id,
            reason=payload.reason.strip(),
        )
    )

    db.commit()
    db.refresh(fm_a)
    db.refresh(fm_b)
    out_a = _serialize_flowmeter(db, fm_a)
    out_b = _serialize_flowmeter(db, fm_b)
    return FlowmeterSwapOut(
        flowmeter_a=out_a,
        flowmeter_b=out_b,
        message=f"Swap completed: {out_a.code} is now at {out_a.storage_code}, and {out_b.code} is now at {out_b.storage_code}.",
    )


@router.post("/flowmeters/{flowmeter_id}/relocate", response_model=FlowmeterOut)
def relocate_flowmeter(
    flowmeter_id: uuid.UUID,
    payload: FlowmeterRelocateRequest,
    current_user: User = Depends(require_permission("flowmeter:relocate")),
    db: Session = Depends(get_db),
):
    """Move a single flowmeter to another storage (and optionally reassign lubricant product after flushing)."""
    fm = db.get(Flowmeter, flowmeter_id)
    if not fm or not fm.is_active:
        raise HTTPException(status_code=404, detail="Flowmeter not found or inactive.")

    target_storage = db.get(Storage, payload.target_storage_id)
    if not target_storage or not target_storage.is_active:
        raise HTTPException(status_code=400, detail="Target storage not found or inactive.")

    new_product_id = payload.target_product_id or fm.product_id
    target_product = db.get(LubricantProduct, new_product_id)
    if not target_product or not target_product.is_active:
        raise HTTPException(status_code=400, detail="Target lubricant product is not active.")

    if fm.storage_id == payload.target_storage_id and fm.product_id == new_product_id:
        raise HTTPException(
            status_code=400,
            detail="Target storage and product are the same as the flowmeter's current assignment.",
        )

    old_storage_id = fm.storage_id
    old_product_id = fm.product_id
    old_reading = Decimal(fm.current_reading)
    new_reading = Decimal(payload.new_reading) if payload.new_reading is not None else old_reading

    event_type = "RELOCATE" if old_storage_id != payload.target_storage_id else "PRODUCT_CHANGE"

    fm.storage_id = payload.target_storage_id
    fm.product_id = new_product_id
    fm.uom = target_product.uom
    fm.current_reading = new_reading

    ev_time = payload.effective_time or datetime.now().time().replace(second=0, microsecond=0)
    db.add(
        FlowmeterHistory(
            flowmeter_id=fm.id,
            counterpart_flowmeter_id=None,
            event_type=event_type,
            event_date=payload.effective_date,
            event_time=ev_time,
            from_storage_id=old_storage_id,
            to_storage_id=fm.storage_id,
            from_product_id=old_product_id,
            to_product_id=fm.product_id,
            reading_before=old_reading,
            reading_after=new_reading,
            actor_id=current_user.id,
            reason=payload.reason.strip(),
        )
    )
    db.commit()
    db.refresh(fm)
    return _serialize_flowmeter(db, fm)


@router.patch("/flowmeters/{flowmeter_id}", response_model=FlowmeterOut)
def update_flowmeter(
    flowmeter_id: uuid.UUID,
    payload: FlowmeterUpdate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = db.get(Flowmeter, flowmeter_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Flowmeter not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    db.commit()
    db.refresh(obj)
    return _serialize_flowmeter(db, obj)


@router.post("/flowmeters/{flowmeter_id}/calibrate", response_model=FlowmeterOut)
def calibrate_flowmeter(
    flowmeter_id: uuid.UUID,
    payload: FlowmeterCalibrateRequest,
    current_user: User = Depends(require_permission("inventory:adjust")),
    db: Session = Depends(get_db),
):
    obj = db.get(Flowmeter, flowmeter_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Flowmeter not found")
    old_reading = Decimal(obj.current_reading)
    obj.current_reading = payload.new_reading
    obj.last_calibrated_at = payload.calibration_date
    cal_time = payload.calibration_time or datetime.now().time().replace(second=0, microsecond=0)
    db.add(
        FlowmeterHistory(
            flowmeter_id=obj.id,
            counterpart_flowmeter_id=None,
            event_type="CALIBRATE",
            event_date=payload.calibration_date,
            event_time=cal_time,
            from_storage_id=obj.storage_id,
            to_storage_id=obj.storage_id,
            from_product_id=obj.product_id,
            to_product_id=obj.product_id,
            reading_before=old_reading,
            reading_after=payload.new_reading,
            actor_id=current_user.id,
            reason=payload.notes.strip(),
        )
    )
    db.commit()
    db.refresh(obj)
    return _serialize_flowmeter(db, obj)


# ==================== HEAVY EQUIPMENT ====================
@router.get("/equipments", response_model=PaginatedResponse[EquipmentOut])
def list_equipments(
    search: str | None = Query(None),
    site_id: uuid.UUID | None = Query(None),
    unit_type: str | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = select(Equipment).order_by(Equipment.unit_code)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Equipment.unit_code.ilike(like),
                Equipment.brand_model.ilike(like),
                Equipment.unit_type.ilike(like),
            )
        )
    if site_id:
        stmt = stmt.where(Equipment.site_id == site_id)
    if unit_type:
        stmt = stmt.where(Equipment.unit_type == unit_type)
    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_equipment(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/equipments", response_model=EquipmentOut, status_code=status.HTTP_201_CREATED)
def create_equipment(
    payload: EquipmentCreate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    if not db.get(Site, payload.site_id):
        raise HTTPException(status_code=400, detail="Invalid site_id")
    obj = Equipment(
        unit_code=payload.unit_code.strip().upper(),
        unit_type=payload.unit_type.strip().upper(),
        brand_model=payload.brand_model.strip(),
        site_id=payload.site_id,
        last_hm=payload.last_hm,
        last_km=payload.last_km,
    )
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return _serialize_equipment(db, obj)


@router.patch("/equipments/{equipment_id}", response_model=EquipmentOut)
def update_equipment(
    equipment_id: uuid.UUID,
    payload: EquipmentUpdate,
    _: User = Depends(require_permission("master:manage")),
    db: Session = Depends(get_db),
):
    obj = db.get(Equipment, equipment_id)
    if not obj:
        raise HTTPException(status_code=404, detail="Equipment not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(obj, k, v)
    db.commit()
    db.refresh(obj)
    return _serialize_equipment(db, obj)
