from datetime import date, datetime, time
from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import PaginationParams, get_pagination, require_permission
from app.db.session import get_db
from app.models.master import (
    Equipment,
    Flowmeter,
    LubricantProduct,
    Site,
    Storage,
    Supplier,
)
from app.models.rbac import User
from app.models.transaction import (
    GoodsReceipt,
    LubeIssue,
    StockMovement,
    StorageStock,
    StorageTransfer,
)
from app.schemas.common import PaginatedResponse
from app.schemas.transaction import (
    GoodsReceiptCreate,
    GoodsReceiptOut,
    LubeIssueCreate,
    LubeIssueOut,
    StockAdjustmentCreate,
    StockMovementOut,
    StorageStockOut,
    StorageTransferCreate,
    StorageTransferOut,
    VoidRequest,
)
from app.services.inventory_service import (
    apply_stock_delta,
    get_or_create_stock,
    next_document_number,
    next_gr_number,
    next_issue_number,
    next_transfer_number,
    validate_flowmeter_reading,
)
from app.services.pagination import paginate_select

router = APIRouter(tags=["Operations & Inventory"])


def _now_time() -> time:
    return datetime.now().time().replace(second=0, microsecond=0)


# ==================== SERIALIZERS ====================
def _serialize_gr(db: Session, gr: GoodsReceipt) -> GoodsReceiptOut:
    st = db.get(Storage, gr.storage_id)
    sup = db.get(Supplier, gr.supplier_id)
    prod = db.get(LubricantProduct, gr.product_id)
    user = db.get(User, gr.received_by_id)
    return GoodsReceiptOut(
        id=gr.id,
        receipt_number=gr.receipt_number,
        receipt_date=gr.receipt_date,
        receipt_time=gr.receipt_time,
        shift=gr.shift,
        storage_id=gr.storage_id,
        storage_code=st.code if st else None,
        storage_name=st.name if st else None,
        supplier_id=gr.supplier_id,
        supplier_name=sup.name if sup else None,
        product_id=gr.product_id,
        product_code=prod.code if prod else None,
        product_name=prod.name if prod else None,
        uom=prod.uom if prod else None,
        po_number=gr.po_number,
        do_number=gr.do_number,
        packaging_type=gr.packaging_type,
        package_count=gr.package_count,
        quantity=gr.quantity,
        unit_price=gr.unit_price,
        total_cost=gr.total_cost,
        batch_number=gr.batch_number,
        status=gr.status,
        received_by_id=gr.received_by_id,
        received_by_name=user.full_name if user else None,
        void_reason=gr.void_reason,
        notes=gr.notes,
        created_at=gr.created_at,
    )


def _serialize_issue(db: Session, iss: LubeIssue) -> LubeIssueOut:
    st = db.get(Storage, iss.storage_id)
    fm = db.get(Flowmeter, iss.flowmeter_id)
    prod = db.get(LubricantProduct, iss.product_id)
    eq = db.get(Equipment, iss.equipment_id)
    op = db.get(User, iss.operator_id)
    return LubeIssueOut(
        id=iss.id,
        issue_number=iss.issue_number,
        issue_date=iss.issue_date,
        issue_time=iss.issue_time,
        shift=iss.shift,
        storage_id=iss.storage_id,
        storage_code=st.code if st else None,
        storage_name=st.name if st else None,
        flowmeter_id=iss.flowmeter_id,
        flowmeter_code=fm.code if fm else None,
        flowmeter_name=fm.name if fm else None,
        product_id=iss.product_id,
        product_code=prod.code if prod else None,
        product_name=prod.name if prod else None,
        uom=prod.uom if prod else None,
        equipment_id=iss.equipment_id,
        equipment_code=eq.unit_code if eq else None,
        equipment_type=eq.unit_type if eq else None,
        equipment_model=eq.brand_model if eq else None,
        compartment=iss.compartment,
        service_type=iss.service_type,
        work_order_number=iss.work_order_number,
        unit_hm=iss.unit_hm,
        unit_km=iss.unit_km,
        expected_flowmeter_start=iss.expected_flowmeter_start,
        flowmeter_start=iss.flowmeter_start,
        flowmeter_end=iss.flowmeter_end,
        quantity=iss.quantity,
        meter_gap=iss.meter_gap,
        unit_price=iss.unit_price,
        total_cost=iss.total_cost,
        operator_id=iss.operator_id,
        operator_name=op.full_name if op else None,
        receiver_name=iss.receiver_name,
        status=iss.status,
        void_reason=iss.void_reason,
        notes=iss.notes,
        created_at=iss.created_at,
    )


def _serialize_transfer(db: Session, trf: StorageTransfer) -> StorageTransferOut:
    src = db.get(Storage, trf.source_storage_id)
    dst = db.get(Storage, trf.destination_storage_id)
    fm = db.get(Flowmeter, trf.source_flowmeter_id)
    prod = db.get(LubricantProduct, trf.product_id)
    op = db.get(User, trf.operator_id)
    return StorageTransferOut(
        id=trf.id,
        transfer_number=trf.transfer_number,
        transfer_date=trf.transfer_date,
        transfer_time=trf.transfer_time,
        shift=trf.shift,
        source_storage_id=trf.source_storage_id,
        source_storage_code=src.code if src else None,
        source_storage_name=src.name if src else None,
        destination_storage_id=trf.destination_storage_id,
        destination_storage_code=dst.code if dst else None,
        destination_storage_name=dst.name if dst else None,
        source_flowmeter_id=trf.source_flowmeter_id,
        source_flowmeter_code=fm.code if fm else None,
        source_flowmeter_name=fm.name if fm else None,
        product_id=trf.product_id,
        product_code=prod.code if prod else None,
        product_name=prod.name if prod else None,
        uom=prod.uom if prod else None,
        expected_flowmeter_start=trf.expected_flowmeter_start,
        flowmeter_start=trf.flowmeter_start,
        flowmeter_end=trf.flowmeter_end,
        quantity=trf.quantity,
        meter_gap=trf.meter_gap,
        operator_id=trf.operator_id,
        operator_name=op.full_name if op else None,
        received_by_name=trf.received_by_name,
        status=trf.status,
        void_reason=trf.void_reason,
        notes=trf.notes,
        created_at=trf.created_at,
    )


def _serialize_stock(db: Session, st_row: StorageStock) -> StorageStockOut:
    storage = db.get(Storage, st_row.storage_id)
    site = db.get(Site, storage.site_id) if storage else None
    prod = db.get(LubricantProduct, st_row.product_id)
    min_level = prod.min_stock_level if prod else Decimal("0.00")
    unit_price = prod.unit_price if prod else Decimal("0.00")
    qty = Decimal(st_row.quantity)
    return StorageStockOut(
        id=st_row.id,
        storage_id=st_row.storage_id,
        storage_code=storage.code if storage else None,
        storage_name=storage.name if storage else None,
        storage_type=storage.storage_type if storage else None,
        site_name=site.name if site else None,
        product_id=st_row.product_id,
        product_code=prod.code if prod else None,
        product_name=prod.name if prod else None,
        product_category=prod.category if prod else None,
        viscosity_grade=prod.viscosity_grade if prod else None,
        uom=prod.uom if prod else None,
        quantity=qty,
        min_stock_level=min_level,
        unit_price=unit_price,
        stock_value=qty * Decimal(unit_price),
        is_low_stock=qty <= Decimal(min_level),
    )


def _serialize_movement(db: Session, mv: StockMovement) -> StockMovementOut:
    storage = db.get(Storage, mv.storage_id)
    prod = db.get(LubricantProduct, mv.product_id)
    fm = db.get(Flowmeter, mv.flowmeter_id) if mv.flowmeter_id else None
    actor = db.get(User, mv.actor_id)
    return StockMovementOut(
        id=mv.id,
        movement_date=mv.movement_date,
        movement_time=mv.movement_time,
        storage_id=mv.storage_id,
        storage_code=storage.code if storage else None,
        storage_name=storage.name if storage else None,
        product_id=mv.product_id,
        product_code=prod.code if prod else None,
        product_name=prod.name if prod else None,
        uom=prod.uom if prod else None,
        flowmeter_id=mv.flowmeter_id,
        flowmeter_code=fm.code if fm else None,
        movement_type=mv.movement_type,
        reference_type=mv.reference_type,
        reference_number=mv.reference_number,
        quantity_delta=mv.quantity_delta,
        balance_before=mv.balance_before,
        balance_after=mv.balance_after,
        flowmeter_start=mv.flowmeter_start,
        flowmeter_end=mv.flowmeter_end,
        actor_id=mv.actor_id,
        actor_name=actor.full_name if actor else None,
        notes=mv.notes,
        created_at=mv.created_at,
    )


# ==================== 1. WAREHOUSE RECEIVING (GR) ====================
@router.get("/receiving", response_model=PaginatedResponse[GoodsReceiptOut])
def list_goods_receipts(
    search: str | None = Query(None),
    storage_id: uuid.UUID | None = Query(None),
    product_id: uuid.UUID | None = Query(None),
    status_filter: str | None = Query(None, alias="status"),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(require_permission("receiving:view")),
    db: Session = Depends(get_db),
):
    stmt = select(GoodsReceipt).order_by(
        GoodsReceipt.receipt_date.desc(),
        GoodsReceipt.receipt_time.desc(),
        GoodsReceipt.created_at.desc(),
    )
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                GoodsReceipt.receipt_number.ilike(like),
                GoodsReceipt.po_number.ilike(like),
                GoodsReceipt.do_number.ilike(like),
                GoodsReceipt.batch_number.ilike(like),
            )
        )
    if storage_id:
        stmt = stmt.where(GoodsReceipt.storage_id == storage_id)
    if product_id:
        stmt = stmt.where(GoodsReceipt.product_id == product_id)
    if status_filter:
        stmt = stmt.where(GoodsReceipt.status == status_filter)
    if start_date:
        stmt = stmt.where(GoodsReceipt.receipt_date >= start_date)
    if end_date:
        stmt = stmt.where(GoodsReceipt.receipt_date <= end_date)

    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_gr(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/receiving", response_model=GoodsReceiptOut, status_code=status.HTTP_201_CREATED)
def create_goods_receipt(
    payload: GoodsReceiptCreate,
    current_user: User = Depends(require_permission("receiving:create")),
    db: Session = Depends(get_db),
):
    storage = db.get(Storage, payload.storage_id)
    if not storage or not storage.is_active:
        raise HTTPException(status_code=400, detail="Destination storage not found or inactive.")
    supplier = db.get(Supplier, payload.supplier_id)
    if not supplier or not supplier.is_active:
        raise HTTPException(status_code=400, detail="Supplier not found or inactive.")
    product = db.get(LubricantProduct, payload.product_id)
    if not product or not product.is_active:
        raise HTTPException(status_code=400, detail="Lubricant product not found or inactive.")

    unit_price = payload.unit_price if payload.unit_price is not None else Decimal(product.unit_price)
    qty = Decimal(payload.quantity)
    total_cost = qty * Decimal(unit_price)

    gr_num = next_gr_number(db, payload.receipt_date)
    tx_time = payload.receipt_time or _now_time()
    gr = GoodsReceipt(
        receipt_number=gr_num,
        receipt_date=payload.receipt_date,
        receipt_time=tx_time,
        shift=payload.shift,
        storage_id=payload.storage_id,
        supplier_id=payload.supplier_id,
        product_id=payload.product_id,
        po_number=payload.po_number.strip().upper(),
        do_number=payload.do_number.strip().upper(),
        packaging_type=payload.packaging_type,
        package_count=payload.package_count,
        quantity=qty,
        unit_price=unit_price,
        total_cost=total_cost,
        batch_number=payload.batch_number,
        status="POSTED",
        received_by_id=current_user.id,
        notes=payload.notes,
    )
    db.add(gr)
    db.flush()

    apply_stock_delta(
        db,
        movement_date=payload.receipt_date,
        movement_time=tx_time,
        storage_id=payload.storage_id,
        product_id=payload.product_id,
        quantity_delta=qty,
        movement_type="RECEIVING",
        reference_type="GOODS_RECEIPT",
        reference_id=gr.id,
        reference_number=gr_num,
        actor_id=current_user.id,
        notes=f"PO {gr.po_number} / DO {gr.do_number}",
    )

    db.commit()
    db.refresh(gr)
    return _serialize_gr(db, gr)


@router.post("/receiving/{gr_id}/void", response_model=GoodsReceiptOut)
def void_goods_receipt(
    gr_id: uuid.UUID,
    payload: VoidRequest,
    current_user: User = Depends(require_permission("receiving:void")),
    db: Session = Depends(get_db),
):
    gr = db.get(GoodsReceipt, gr_id)
    if not gr:
        raise HTTPException(status_code=404, detail="Goods receipt not found.")
    if gr.status == "VOIDED":
        raise HTTPException(status_code=400, detail="Goods receipt has already been voided.")

    apply_stock_delta(
        db,
        movement_date=date.today(),
        storage_id=gr.storage_id,
        product_id=gr.product_id,
        quantity_delta=-Decimal(gr.quantity),
        movement_type="VOID_REVERSAL",
        reference_type="GOODS_RECEIPT",
        reference_id=gr.id,
        reference_number=gr.receipt_number,
        actor_id=current_user.id,
        notes=f"VOID GR: {payload.reason}",
    )
    gr.status = "VOIDED"
    gr.voided_by_id = current_user.id
    gr.void_reason = payload.reason
    db.commit()
    db.refresh(gr)
    return _serialize_gr(db, gr)


# ==================== 2. LUBE ISSUE VIA FLOWMETER ====================
@router.get("/issues", response_model=PaginatedResponse[LubeIssueOut])
def list_lube_issues(
    search: str | None = Query(None),
    storage_id: uuid.UUID | None = Query(None),
    product_id: uuid.UUID | None = Query(None),
    equipment_id: uuid.UUID | None = Query(None),
    compartment: str | None = Query(None),
    status_filter: str | None = Query(None, alias="status"),
    only_gaps: bool = Query(False),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(require_permission("issue:view")),
    db: Session = Depends(get_db),
):
    stmt = select(LubeIssue).order_by(
        LubeIssue.issue_date.desc(),
        LubeIssue.issue_time.desc(),
        LubeIssue.created_at.desc(),
    )
    if search:
        like = f"%{search.strip()}%"
        eq_ids = select(Equipment.id).where(Equipment.unit_code.ilike(like))
        stmt = stmt.where(
            or_(
                LubeIssue.issue_number.ilike(like),
                LubeIssue.work_order_number.ilike(like),
                LubeIssue.receiver_name.ilike(like),
                LubeIssue.equipment_id.in_(eq_ids),
            )
        )
    if storage_id:
        stmt = stmt.where(LubeIssue.storage_id == storage_id)
    if product_id:
        stmt = stmt.where(LubeIssue.product_id == product_id)
    if equipment_id:
        stmt = stmt.where(LubeIssue.equipment_id == equipment_id)
    if compartment:
        stmt = stmt.where(LubeIssue.compartment == compartment)
    if status_filter:
        stmt = stmt.where(LubeIssue.status == status_filter)
    if only_gaps:
        stmt = stmt.where(LubeIssue.meter_gap > 0)
    if start_date:
        stmt = stmt.where(LubeIssue.issue_date >= start_date)
    if end_date:
        stmt = stmt.where(LubeIssue.issue_date <= end_date)

    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_issue(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/issues", response_model=LubeIssueOut, status_code=status.HTTP_201_CREATED)
def create_lube_issue(
    payload: LubeIssueCreate,
    current_user: User = Depends(require_permission("issue:create")),
    db: Session = Depends(get_db),
):
    equipment = db.get(Equipment, payload.equipment_id)
    if not equipment or not equipment.is_active:
        raise HTTPException(status_code=400, detail="Equipment unit not found or inactive.")

    flowmeter, product, expected_start, quantity, meter_gap = validate_flowmeter_reading(
        db,
        storage_id=payload.storage_id,
        flowmeter_id=payload.flowmeter_id,
        flowmeter_start=payload.flowmeter_start,
        flowmeter_end=payload.flowmeter_end,
        notes=payload.notes,
    )

    issue_num = next_issue_number(db, payload.issue_date)
    tx_time = payload.issue_time or _now_time()
    unit_price = Decimal(product.unit_price)
    total_cost = quantity * unit_price

    issue = LubeIssue(
        issue_number=issue_num,
        issue_date=payload.issue_date,
        issue_time=tx_time,
        shift=payload.shift,
        storage_id=payload.storage_id,
        flowmeter_id=flowmeter.id,
        product_id=product.id,
        equipment_id=equipment.id,
        compartment=payload.compartment,
        service_type=payload.service_type,
        work_order_number=payload.work_order_number.strip().upper() if payload.work_order_number else None,
        unit_hm=payload.unit_hm,
        unit_km=payload.unit_km,
        expected_flowmeter_start=expected_start,
        flowmeter_start=payload.flowmeter_start,
        flowmeter_end=payload.flowmeter_end,
        quantity=quantity,
        meter_gap=meter_gap,
        unit_price=unit_price,
        total_cost=total_cost,
        operator_id=current_user.id,
        receiver_name=payload.receiver_name,
        status="POSTED",
        notes=payload.notes,
    )
    db.add(issue)
    db.flush()

    apply_stock_delta(
        db,
        movement_date=payload.issue_date,
        movement_time=tx_time,
        storage_id=payload.storage_id,
        product_id=product.id,
        quantity_delta=-quantity,
        movement_type="ISSUE",
        reference_type="LUBE_ISSUE",
        reference_id=issue.id,
        reference_number=issue_num,
        actor_id=current_user.id,
        flowmeter_id=flowmeter.id,
        flowmeter_start=payload.flowmeter_start,
        flowmeter_end=payload.flowmeter_end,
        notes=f"Unit {equipment.unit_code} ({payload.compartment}) HM {payload.unit_hm}",
    )

    # Advance flowmeter totalizer & latest equipment HM/KM
    flowmeter.current_reading = payload.flowmeter_end
    if Decimal(payload.unit_hm) > Decimal(equipment.last_hm):
        equipment.last_hm = payload.unit_hm
    if Decimal(payload.unit_km) > Decimal(equipment.last_km):
        equipment.last_km = payload.unit_km

    db.commit()
    db.refresh(issue)
    return _serialize_issue(db, issue)


@router.post("/issues/{issue_id}/void", response_model=LubeIssueOut)
def void_lube_issue(
    issue_id: uuid.UUID,
    payload: VoidRequest,
    current_user: User = Depends(require_permission("issue:void")),
    db: Session = Depends(get_db),
):
    issue = db.get(LubeIssue, issue_id)
    if not issue:
        raise HTTPException(status_code=404, detail="Issue transaction not found.")
    if issue.status == "VOIDED":
        raise HTTPException(status_code=400, detail="Issue transaction has already been voided.")

    apply_stock_delta(
        db,
        movement_date=date.today(),
        storage_id=issue.storage_id,
        product_id=issue.product_id,
        quantity_delta=Decimal(issue.quantity),
        movement_type="VOID_REVERSAL",
        reference_type="LUBE_ISSUE",
        reference_id=issue.id,
        reference_number=issue.issue_number,
        actor_id=current_user.id,
        flowmeter_id=issue.flowmeter_id,
        notes=f"VOID ISSUE: {payload.reason}",
    )

    # Roll back flowmeter only if this was the latest transaction on that flowmeter
    fm = db.get(Flowmeter, issue.flowmeter_id)
    if fm and Decimal(fm.current_reading) == Decimal(issue.flowmeter_end):
        fm.current_reading = issue.expected_flowmeter_start

    issue.status = "VOIDED"
    issue.voided_by_id = current_user.id
    issue.void_reason = payload.reason
    db.commit()
    db.refresh(issue)
    return _serialize_issue(db, issue)


# ==================== 3. INTER-STORAGE TRANSFER VIA FLOWMETER ====================
@router.get("/transfers", response_model=PaginatedResponse[StorageTransferOut])
def list_storage_transfers(
    search: str | None = Query(None),
    source_storage_id: uuid.UUID | None = Query(None),
    destination_storage_id: uuid.UUID | None = Query(None),
    product_id: uuid.UUID | None = Query(None),
    status_filter: str | None = Query(None, alias="status"),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(require_permission("transfer:view")),
    db: Session = Depends(get_db),
):
    stmt = select(StorageTransfer).order_by(
        StorageTransfer.transfer_date.desc(),
        StorageTransfer.transfer_time.desc(),
        StorageTransfer.created_at.desc(),
    )
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                StorageTransfer.transfer_number.ilike(like),
                StorageTransfer.received_by_name.ilike(like),
                StorageTransfer.notes.ilike(like),
            )
        )
    if source_storage_id:
        stmt = stmt.where(StorageTransfer.source_storage_id == source_storage_id)
    if destination_storage_id:
        stmt = stmt.where(StorageTransfer.destination_storage_id == destination_storage_id)
    if product_id:
        stmt = stmt.where(StorageTransfer.product_id == product_id)
    if status_filter:
        stmt = stmt.where(StorageTransfer.status == status_filter)
    if start_date:
        stmt = stmt.where(StorageTransfer.transfer_date >= start_date)
    if end_date:
        stmt = stmt.where(StorageTransfer.transfer_date <= end_date)

    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_transfer(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/transfers", response_model=StorageTransferOut, status_code=status.HTTP_201_CREATED)
def create_storage_transfer(
    payload: StorageTransferCreate,
    current_user: User = Depends(require_permission("transfer:create")),
    db: Session = Depends(get_db),
):
    if payload.source_storage_id == payload.destination_storage_id:
        raise HTTPException(
            status_code=400,
            detail="Source storage and destination storage cannot be the same.",
        )

    dst_storage = db.get(Storage, payload.destination_storage_id)
    if not dst_storage or not dst_storage.is_active:
        raise HTTPException(status_code=400, detail="Destination storage not found or inactive.")

    flowmeter, product, expected_start, quantity, meter_gap = validate_flowmeter_reading(
        db,
        storage_id=payload.source_storage_id,
        flowmeter_id=payload.source_flowmeter_id,
        flowmeter_start=payload.flowmeter_start,
        flowmeter_end=payload.flowmeter_end,
        notes=payload.notes,
    )

    trf_num = next_transfer_number(db, payload.transfer_date)
    tx_time = payload.transfer_time or _now_time()
    trf = StorageTransfer(
        transfer_number=trf_num,
        transfer_date=payload.transfer_date,
        transfer_time=tx_time,
        shift=payload.shift,
        source_storage_id=payload.source_storage_id,
        destination_storage_id=payload.destination_storage_id,
        source_flowmeter_id=flowmeter.id,
        product_id=product.id,
        expected_flowmeter_start=expected_start,
        flowmeter_start=payload.flowmeter_start,
        flowmeter_end=payload.flowmeter_end,
        quantity=quantity,
        meter_gap=meter_gap,
        operator_id=current_user.id,
        received_by_name=payload.received_by_name,
        status="POSTED",
        notes=payload.notes,
    )
    db.add(trf)
    db.flush()

    src_storage = db.get(Storage, payload.source_storage_id)
    src_code = src_storage.code if src_storage else "SRC"

    # Deduct from source storage
    apply_stock_delta(
        db,
        movement_date=payload.transfer_date,
        movement_time=tx_time,
        storage_id=payload.source_storage_id,
        product_id=product.id,
        quantity_delta=-quantity,
        movement_type="TRANSFER_OUT",
        reference_type="STORAGE_TRANSFER",
        reference_id=trf.id,
        reference_number=trf_num,
        actor_id=current_user.id,
        flowmeter_id=flowmeter.id,
        flowmeter_start=payload.flowmeter_start,
        flowmeter_end=payload.flowmeter_end,
        notes=f"Transfer to {dst_storage.code} ({dst_storage.name})",
    )

    # Add to destination storage
    apply_stock_delta(
        db,
        movement_date=payload.transfer_date,
        movement_time=tx_time,
        storage_id=payload.destination_storage_id,
        product_id=product.id,
        quantity_delta=quantity,
        movement_type="TRANSFER_IN",
        reference_type="STORAGE_TRANSFER",
        reference_id=trf.id,
        reference_number=trf_num,
        actor_id=current_user.id,
        flowmeter_id=flowmeter.id,
        flowmeter_start=payload.flowmeter_start,
        flowmeter_end=payload.flowmeter_end,
        notes=f"Received transfer from {src_code}",
    )

    flowmeter.current_reading = payload.flowmeter_end
    db.commit()
    db.refresh(trf)
    return _serialize_transfer(db, trf)


@router.post("/transfers/{transfer_id}/void", response_model=StorageTransferOut)
def void_storage_transfer(
    transfer_id: uuid.UUID,
    payload: VoidRequest,
    current_user: User = Depends(require_permission("transfer:void")),
    db: Session = Depends(get_db),
):
    trf = db.get(StorageTransfer, transfer_id)
    if not trf:
        raise HTTPException(status_code=404, detail="Transfer transaction not found.")
    if trf.status == "VOIDED":
        raise HTTPException(status_code=400, detail="Transfer transaction has already been voided.")

    # Reverse destination first (ensures destination still has enough balance)
    apply_stock_delta(
        db,
        movement_date=date.today(),
        storage_id=trf.destination_storage_id,
        product_id=trf.product_id,
        quantity_delta=-Decimal(trf.quantity),
        movement_type="VOID_REVERSAL",
        reference_type="STORAGE_TRANSFER",
        reference_id=trf.id,
        reference_number=trf.transfer_number,
        actor_id=current_user.id,
        notes=f"VOID TRANSFER (Destination Reversal): {payload.reason}",
    )
    apply_stock_delta(
        db,
        movement_date=date.today(),
        storage_id=trf.source_storage_id,
        product_id=trf.product_id,
        quantity_delta=Decimal(trf.quantity),
        movement_type="VOID_REVERSAL",
        reference_type="STORAGE_TRANSFER",
        reference_id=trf.id,
        reference_number=trf.transfer_number,
        actor_id=current_user.id,
        flowmeter_id=trf.source_flowmeter_id,
        notes=f"VOID TRANSFER (Source Reversal): {payload.reason}",
    )

    fm = db.get(Flowmeter, trf.source_flowmeter_id)
    if fm and Decimal(fm.current_reading) == Decimal(trf.flowmeter_end):
        fm.current_reading = trf.expected_flowmeter_start

    trf.status = "VOIDED"
    trf.voided_by_id = current_user.id
    trf.void_reason = payload.reason
    db.commit()
    db.refresh(trf)
    return _serialize_transfer(db, trf)


# ==================== 4. INVENTORY STOCK & STOCK CARD LEDGER ====================
@router.get("/inventory/stocks", response_model=PaginatedResponse[StorageStockOut])
def list_storage_stocks(
    storage_id: uuid.UUID | None = Query(None),
    product_id: uuid.UUID | None = Query(None),
    storage_type: str | None = Query(None),
    low_stock_only: bool = Query(False),
    search: str | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    stmt = (
        select(StorageStock)
        .join(Storage, Storage.id == StorageStock.storage_id)
        .join(LubricantProduct, LubricantProduct.id == StorageStock.product_id)
        .order_by(Storage.storage_type, Storage.code, LubricantProduct.code)
    )
    if storage_id:
        stmt = stmt.where(StorageStock.storage_id == storage_id)
    if product_id:
        stmt = stmt.where(StorageStock.product_id == product_id)
    if storage_type:
        stmt = stmt.where(Storage.storage_type == storage_type)
    if low_stock_only:
        stmt = stmt.where(StorageStock.quantity <= LubricantProduct.min_stock_level)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Storage.code.ilike(like),
                Storage.name.ilike(like),
                LubricantProduct.code.ilike(like),
                LubricantProduct.name.ilike(like),
            )
        )

    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_stock(db, r) for r in rows], total, pagination.page, pagination.page_size
    )


@router.post("/inventory/adjust", response_model=StorageStockOut)
def adjust_stock(
    payload: StockAdjustmentCreate,
    current_user: User = Depends(require_permission("inventory:adjust")),
    db: Session = Depends(get_db),
):
    if not db.get(Storage, payload.storage_id):
        raise HTTPException(status_code=400, detail="Storage not found.")
    if not db.get(LubricantProduct, payload.product_id):
        raise HTTPException(status_code=400, detail="Product not found.")

    current_stock = get_or_create_stock(db, payload.storage_id, payload.product_id)
    delta = Decimal(payload.actual_quantity) - Decimal(current_stock.quantity)
    if delta == Decimal("0.00"):
        raise HTTPException(status_code=400, detail="Actual balance matches the system balance (no difference).")

    adj_num = next_document_number(
        db, StockMovement, StockMovement.reference_number, "ADJ", payload.adjustment_date
    )
    adj_time = payload.adjustment_time or _now_time()
    updated = apply_stock_delta(
        db,
        movement_date=payload.adjustment_date,
        movement_time=adj_time,
        storage_id=payload.storage_id,
        product_id=payload.product_id,
        quantity_delta=delta,
        movement_type="ADJUSTMENT",
        reference_type="STOCK_OPNAME",
        reference_id=None,
        reference_number=adj_num,
        actor_id=current_user.id,
        notes=payload.notes,
    )
    db.commit()
    db.refresh(updated)
    return _serialize_stock(db, updated)


@router.get("/inventory/movements", response_model=PaginatedResponse[StockMovementOut])
def list_stock_movements(
    storage_id: uuid.UUID | None = Query(None),
    product_id: uuid.UUID | None = Query(None),
    movement_type: str | None = Query(None),
    search: str | None = Query(None),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    pagination: PaginationParams = Depends(get_pagination),
    _: User = Depends(require_permission("inventory:view")),
    db: Session = Depends(get_db),
):
    stmt = select(StockMovement).order_by(
        StockMovement.movement_date.desc(),
        StockMovement.movement_time.desc(),
        StockMovement.created_at.desc(),
    )
    if storage_id:
        stmt = stmt.where(StockMovement.storage_id == storage_id)
    if product_id:
        stmt = stmt.where(StockMovement.product_id == product_id)
    if movement_type:
        stmt = stmt.where(StockMovement.movement_type == movement_type)
    if search:
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                StockMovement.reference_number.ilike(like),
                StockMovement.notes.ilike(like),
            )
        )
    if start_date:
        stmt = stmt.where(StockMovement.movement_date >= start_date)
    if end_date:
        stmt = stmt.where(StockMovement.movement_date <= end_date)

    rows, total = paginate_select(db, stmt, pagination.page, pagination.page_size)
    return PaginatedResponse.create(
        [_serialize_movement(db, r) for r in rows], total, pagination.page, pagination.page_size
    )
