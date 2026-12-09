from collections import defaultdict
from datetime import date
from decimal import Decimal
import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import require_permission
from app.db.session import get_db
from app.models.master import Equipment, Flowmeter, LubricantProduct, Site, Storage
from app.models.rbac import User
from app.models.transaction import (
    GoodsReceipt,
    LubeIssue,
    StorageStock,
    StorageTransfer,
)

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("/overview")
def analytics_overview(
    site_id: uuid.UUID | None = Query(None),
    storage_id: uuid.UUID | None = Query(None),
    category: str | None = Query(None),
    start_date: date | None = Query(None),
    end_date: date | None = Query(None),
    _: User = Depends(require_permission("dashboard:view")),
    db: Session = Depends(get_db),
):
    storages = {s.id: s for s in db.scalars(select(Storage)).all()}
    sites = {s.id: s for s in db.scalars(select(Site)).all()}
    products = {p.id: p for p in db.scalars(select(LubricantProduct)).all()}
    equipments = {e.id: e for e in db.scalars(select(Equipment)).all()}
    flowmeters = list(db.scalars(select(Flowmeter)).all())

    def _storage_matches(sid: uuid.UUID) -> bool:
        if storage_id and sid != storage_id:
            return False
        st = storages.get(sid)
        if site_id and (not st or st.site_id != site_id):
            return False
        return True

    def _product_matches(pid: uuid.UUID) -> bool:
        if not category:
            return True
        pr = products.get(pid)
        return bool(pr and pr.category == category)

    # 1. Live Stocks
    all_stocks = list(db.scalars(select(StorageStock)).all())
    total_oil_liters = Decimal("0.00")
    total_grease_kg = Decimal("0.00")
    total_stock_value = Decimal("0.00")
    low_stock_alerts = []
    stock_by_storage_map = defaultdict(lambda: {"oil_liters": Decimal("0"), "grease_kg": Decimal("0"), "value": Decimal("0"), "sku_count": 0})

    for st_row in all_stocks:
        if not _storage_matches(st_row.storage_id) or not _product_matches(st_row.product_id):
            continue
        prod = products.get(st_row.product_id)
        st = storages.get(st_row.storage_id)
        if not prod or not st:
            continue
        qty = Decimal(st_row.quantity)
        val = qty * Decimal(prod.unit_price)
        total_stock_value += val
        if prod.uom == "KG":
            total_grease_kg += qty
            stock_by_storage_map[st.id]["grease_kg"] += qty
        else:
            total_oil_liters += qty
            stock_by_storage_map[st.id]["oil_liters"] += qty
        stock_by_storage_map[st.id]["value"] += val
        stock_by_storage_map[st.id]["sku_count"] += 1

        if qty <= Decimal(prod.min_stock_level):
            low_stock_alerts.append(
                {
                    "storage_code": st.code,
                    "storage_name": st.name,
                    "storage_type": st.storage_type,
                    "product_code": prod.code,
                    "product_name": prod.name,
                    "quantity": float(qty),
                    "min_stock_level": float(prod.min_stock_level),
                    "uom": prod.uom,
                }
            )

    stock_by_storage = []
    for sid, st in storages.items():
        if not _storage_matches(sid):
            continue
        agg = stock_by_storage_map[sid]
        site = sites.get(st.site_id)
        stock_by_storage.append(
            {
                "storage_id": str(sid),
                "storage_code": st.code,
                "storage_name": st.name,
                "storage_type": st.storage_type,
                "site_name": site.name if site else "-",
                "capacity_liters": float(st.capacity_liters),
                "oil_liters": float(agg["oil_liters"]),
                "grease_kg": float(agg["grease_kg"]),
                "total_value": float(agg["value"]),
                "sku_count": agg["sku_count"],
            }
        )
    stock_by_storage.sort(key=lambda x: x["oil_liters"] + x["grease_kg"], reverse=True)

    # 2. Lube Issues (POSTED only)
    iss_stmt = select(LubeIssue).where(LubeIssue.status == "POSTED")
    if start_date:
        iss_stmt = iss_stmt.where(LubeIssue.issue_date >= start_date)
    if end_date:
        iss_stmt = iss_stmt.where(LubeIssue.issue_date <= end_date)
    issues = [
        i
        for i in db.scalars(iss_stmt).all()
        if _storage_matches(i.storage_id) and _product_matches(i.product_id)
    ]

    total_issue_liters = Decimal("0.00")
    total_issue_kg = Decimal("0.00")
    total_issue_cost = Decimal("0.00")
    meter_gap_count = 0
    total_meter_gap_volume = Decimal("0.00")

    by_product_map = defaultdict(lambda: {"quantity": Decimal("0"), "cost": Decimal("0"), "count": 0})
    by_equipment_map = defaultdict(lambda: {"quantity": Decimal("0"), "cost": Decimal("0"), "count": 0})
    by_compartment_map = defaultdict(lambda: {"quantity": Decimal("0"), "cost": Decimal("0"), "count": 0})
    daily_trend_map = defaultdict(lambda: {"issue_qty": Decimal("0"), "gr_qty": Decimal("0"), "transfer_qty": Decimal("0"), "issue_cost": Decimal("0")})

    for iss in issues:
        prod = products.get(iss.product_id)
        uom = prod.uom if prod else "LITER"
        qty = Decimal(iss.quantity)
        cost = Decimal(iss.total_cost)
        if uom == "KG":
            total_issue_kg += qty
        else:
            total_issue_liters += qty
        total_issue_cost += cost

        if Decimal(iss.meter_gap) > 0:
            meter_gap_count += 1
            total_meter_gap_volume += Decimal(iss.meter_gap)

        by_product_map[iss.product_id]["quantity"] += qty
        by_product_map[iss.product_id]["cost"] += cost
        by_product_map[iss.product_id]["count"] += 1

        by_equipment_map[iss.equipment_id]["quantity"] += qty
        by_equipment_map[iss.equipment_id]["cost"] += cost
        by_equipment_map[iss.equipment_id]["count"] += 1

        by_compartment_map[iss.compartment]["quantity"] += qty
        by_compartment_map[iss.compartment]["cost"] += cost
        by_compartment_map[iss.compartment]["count"] += 1

        day_key = iss.issue_date.isoformat()
        daily_trend_map[day_key]["issue_qty"] += qty
        daily_trend_map[day_key]["issue_cost"] += cost

    # 3. Goods Receipts (POSTED only)
    gr_stmt = select(GoodsReceipt).where(GoodsReceipt.status == "POSTED")
    if start_date:
        gr_stmt = gr_stmt.where(GoodsReceipt.receipt_date >= start_date)
    if end_date:
        gr_stmt = gr_stmt.where(GoodsReceipt.receipt_date <= end_date)
    receipts = [
        r
        for r in db.scalars(gr_stmt).all()
        if _storage_matches(r.storage_id) and _product_matches(r.product_id)
    ]
    total_gr_qty = sum((Decimal(r.quantity) for r in receipts), Decimal("0.00"))
    total_gr_cost = sum((Decimal(r.total_cost) for r in receipts), Decimal("0.00"))
    for r in receipts:
        daily_trend_map[r.receipt_date.isoformat()]["gr_qty"] += Decimal(r.quantity)

    # 4. Transfers (POSTED only)
    trf_stmt = select(StorageTransfer).where(StorageTransfer.status == "POSTED")
    if start_date:
        trf_stmt = trf_stmt.where(StorageTransfer.transfer_date >= start_date)
    if end_date:
        trf_stmt = trf_stmt.where(StorageTransfer.transfer_date <= end_date)
    transfers = [
        t
        for t in db.scalars(trf_stmt).all()
        if (_storage_matches(t.source_storage_id) or _storage_matches(t.destination_storage_id))
        and _product_matches(t.product_id)
    ]
    total_transfer_qty = sum((Decimal(t.quantity) for t in transfers), Decimal("0.00"))
    for t in transfers:
        if Decimal(t.meter_gap) > 0:
            meter_gap_count += 1
            total_meter_gap_volume += Decimal(t.meter_gap)
        daily_trend_map[t.transfer_date.isoformat()]["transfer_qty"] += Decimal(t.quantity)

    # Active flowmeters matching filter
    active_flowmeters = [
        fm for fm in flowmeters
        if fm.is_active and _storage_matches(fm.storage_id) and _product_matches(fm.product_id)
    ]

    consumption_by_product = []
    for pid, agg in by_product_map.items():
        pr = products.get(pid)
        consumption_by_product.append(
            {
                "product_code": pr.code if pr else "-",
                "product_name": pr.name if pr else "-",
                "category": pr.category if pr else "-",
                "uom": pr.uom if pr else "LITER",
                "total_quantity": float(agg["quantity"]),
                "total_cost": float(agg["cost"]),
                "issue_count": agg["count"],
            }
        )
    consumption_by_product.sort(key=lambda x: x["total_quantity"], reverse=True)

    consumption_by_equipment = []
    for eid, agg in by_equipment_map.items():
        eq = equipments.get(eid)
        consumption_by_equipment.append(
            {
                "unit_code": eq.unit_code if eq else "-",
                "unit_type": eq.unit_type if eq else "-",
                "brand_model": eq.brand_model if eq else "-",
                "last_hm": float(eq.last_hm) if eq else 0.0,
                "total_quantity": float(agg["quantity"]),
                "total_cost": float(agg["cost"]),
                "issue_count": agg["count"],
            }
        )
    consumption_by_equipment.sort(key=lambda x: x["total_quantity"], reverse=True)

    consumption_by_compartment = [
        {
            "compartment": comp,
            "total_quantity": float(agg["quantity"]),
            "total_cost": float(agg["cost"]),
            "issue_count": agg["count"],
        }
        for comp, agg in by_compartment_map.items()
    ]
    consumption_by_compartment.sort(key=lambda x: x["total_quantity"], reverse=True)

    daily_trend = [
        {
            "date": day_key,
            "issue_qty": float(vals["issue_qty"]),
            "gr_qty": float(vals["gr_qty"]),
            "transfer_qty": float(vals["transfer_qty"]),
            "issue_cost": float(vals["issue_cost"]),
        }
        for day_key, vals in sorted(daily_trend_map.items())[-14:]
    ]

    return {
        "kpis": {
            "total_oil_stock_liters": float(total_oil_liters),
            "total_grease_stock_kg": float(total_grease_kg),
            "total_stock_value": float(total_stock_value),
            "low_stock_count": len(low_stock_alerts),
            "total_issue_liters": float(total_issue_liters),
            "total_issue_kg": float(total_issue_kg),
            "total_issue_cost": float(total_issue_cost),
            "total_issue_count": len(issues),
            "total_gr_qty": float(total_gr_qty),
            "total_gr_cost": float(total_gr_cost),
            "total_gr_count": len(receipts),
            "total_transfer_qty": float(total_transfer_qty),
            "total_transfer_count": len(transfers),
            "active_flowmeters": len(active_flowmeters),
            "meter_gap_count": meter_gap_count,
            "meter_gap_volume": float(total_meter_gap_volume),
        },
        "stock_by_storage": stock_by_storage,
        "low_stock_alerts": low_stock_alerts,
        "consumption_by_product": consumption_by_product[:8],
        "consumption_by_equipment": consumption_by_equipment[:8],
        "consumption_by_compartment": consumption_by_compartment,
        "daily_trend": daily_trend,
    }
