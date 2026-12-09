from datetime import date, time, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.session import Base, SessionLocal, engine
import app.models  # noqa: F401
from app.models.master import (
    Department,
    Equipment,
    Flowmeter,
    LubricantProduct,
    Site,
    Storage,
    Supplier,
)
from app.models.rbac import Permission, Role, RolePermission, User, UserRole
from app.models.transaction import GoodsReceipt, LubeIssue, StorageTransfer
from app.services.inventory_service import (
    apply_stock_delta,
    next_gr_number,
    next_issue_number,
    next_transfer_number,
)


def _get_or_create(db: Session, model, unique_kwargs: dict, defaults: dict | None = None):
    stmt = select(model).filter_by(**unique_kwargs)
    obj = db.scalar(stmt)
    if obj:
        return obj, False
    data = {**unique_kwargs, **(defaults or {})}
    obj = model(**data)
    db.add(obj)
    db.flush()
    return obj, True


def seed() -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        # 1. Permissions (Zero Hardcoded Roles)
        perm_specs = [
            ("*", "system", "all", "Full unrestricted system access"),
            ("dashboard:view", "dashboard", "view", "View analytics dashboard and stock monitoring"),
            ("receiving:view", "receiving", "view", "View warehouse goods receipt (GR) history"),
            ("receiving:create", "receiving", "create", "Record incoming oil & grease receipts from suppliers"),
            ("receiving:void", "receiving", "void", "Void goods receipt transactions"),
            ("issue:view", "issue", "view", "View lubricant issue history for heavy equipment"),
            ("issue:create", "issue", "create", "Issue oil & grease via flowmeter"),
            ("issue:void", "issue", "void", "Void lubricant issue transactions"),
            ("transfer:view", "transfer", "view", "View inter-storage transfer history"),
            ("transfer:create", "transfer", "create", "Transfer stock between storages via flowmeter"),
            ("transfer:void", "transfer", "void", "Void inter-storage transfer transactions"),
            ("inventory:view", "inventory", "view", "View stock balances and stock ledger"),
            ("inventory:adjust", "inventory", "adjust", "Perform stock count adjustments and flowmeter calibration"),
            ("flowmeter:relocate", "flowmeter", "relocate", "Relocate and swap flowmeters between storages in the field"),
            ("master:manage", "master", "manage", "Manage sites, storages, flowmeters, products, equipment, and suppliers"),
            ("rbac:manage", "rbac", "manage", "Manage roles, permission matrix, and users/operators"),
        ]
        perms_by_code = {}
        for code, mod, act, desc in perm_specs:
            p, created = _get_or_create(
                db,
                Permission,
                {"code": code},
                {"module": mod, "action": act, "description": desc},
            )
            if not created and p.description != desc:
                p.description = desc
            perms_by_code[code] = p

        # 2. Roles
        role_specs = [
            ("ADMIN", "System Admin / Superintendent", "Full access to all oil & grease operations", True, ["*"]),
            (
                "OPERATOR_LUBE",
                "Lube Operator",
                "Lube Bay / Lube Truck operator — equipment issues and transfers via flowmeter",
                True,
                [
                    "dashboard:view",
                    "issue:view",
                    "issue:create",
                    "transfer:view",
                    "transfer:create",
                    "inventory:view",
                    "flowmeter:relocate",
                ],
            ),
            (
                "WAREHOUSE",
                "Oil & Grease Warehouseman",
                "Manages main warehouse goods receipts, transfers to lube bays/trucks, and stock control",
                True,
                [
                    "dashboard:view",
                    "receiving:view",
                    "receiving:create",
                    "receiving:void",
                    "transfer:view",
                    "transfer:create",
                    "issue:view",
                    "inventory:view",
                    "inventory:adjust",
                    "flowmeter:relocate",
                ],
            ),
            (
                "SUPERVISOR",
                "Plant / Lube Supervisor",
                "Monitors unit consumption analytics, flowmeter gap audits, and stock balances",
                True,
                [
                    "dashboard:view",
                    "receiving:view",
                    "issue:view",
                    "transfer:view",
                    "inventory:view",
                    "flowmeter:relocate",
                ],
            ),
        ]
        roles_by_code = {}
        for code, name, desc, is_sys, perm_codes in role_specs:
            role, created = _get_or_create(
                db,
                Role,
                {"code": code},
                {"name": name, "description": desc, "is_system": is_sys},
            )
            roles_by_code[code] = role
            if created:
                for pcode in perm_codes:
                    db.add(RolePermission(role_id=role.id, permission_id=perms_by_code[pcode].id))
            else:
                if role.is_system:
                    role.name = name
                    role.description = desc
                # Ensure newly introduced system permissions are linked idempotently
                existing_pids = set(
                    db.scalars(select(RolePermission.permission_id).where(RolePermission.role_id == role.id)).all()
                )
                for pcode in perm_codes:
                    pid = perms_by_code[pcode].id
                    if pid not in existing_pids:
                        db.add(RolePermission(role_id=role.id, permission_id=pid))

        # 3. Sites & Departments
        site_kpc, _ = _get_or_create(db, Site, {"code": "SITE-KPC"}, {"name": "Pit Sangatta", "region": "Kalimantan Timur"})
        site_adro, _ = _get_or_create(db, Site, {"code": "SITE-ADRO"}, {"name": "Pit Tutupan", "region": "Kalimantan Selatan"})

        dept_plant, _ = _get_or_create(db, Department, {"code": "PLANT"}, {"name": "Plant & Maintenance"})
        dept_whse, _ = _get_or_create(db, Department, {"code": "WHSE"}, {"name": "Warehouse & Logistics"})

        # 4. Suppliers
        sup_pertamina, _ = _get_or_create(
            db,
            Supplier,
            {"code": "SUP-PTM"},
            {
                "name": "PT Pertamina Lubricants",
                "contact_person": "Hendra Wijaya",
                "phone": "0549-221900",
                "email": "industrial@pertaminalubricants.co.id",
                "address": "Balikpapan Industrial Depot, Kaltim",
            },
        )
        sup_shell, _ = _get_or_create(
            db,
            Supplier,
            {"code": "SUP-SHL"},
            {
                "name": "PT Shell Indonesia Mining Supply",
                "contact_person": "Rina Kartika",
                "phone": "0542-778120",
                "email": "mining.lubes@shell.co.id",
                "address": "Samarinda Fuel & Lube Terminal, Kaltim",
            },
        )

        # 5. Lubricant Products (Standar Tambang)
        prod_specs = [
            ("OIL-15W40", "Engine Oil SAE 15W-40 CI-4", "ENGINE_OIL", "SAE 15W-40", "Medran / Rimula R4", "LITER", Decimal("600.00"), Decimal("62000")),
            ("OIL-HYD46", "Hydraulic Oil ISO VG 46 AW", "HYDRAULIC_OIL", "ISO VG 46", "Turalik / Tellus S2", "LITER", Decimal("500.00"), Decimal("54000")),
            ("OIL-TO4-30", "Transmission Oil TO-4 SAE 30", "TRANSMISSION_OIL", "SAE 30 TO-4", "Spirax S4 CX 30", "LITER", Decimal("300.00"), Decimal("68000")),
            ("OIL-TO4-50", "Final Drive Oil TO-4 SAE 50", "FINAL_DRIVE_OIL", "SAE 50 TO-4", "Spirax S4 CX 50", "LITER", Decimal("250.00"), Decimal("72000")),
            ("GRS-EP2", "Grease Lithium Complex NLGI EP-2", "GREASE", "NLGI #2 EP", "Gadus S3 V220C", "KG", Decimal("120.00"), Decimal("95000")),
            ("CLT-ELC50", "Extended Life Coolant 50/50", "COOLANT", "50/50 Premix", "CAT ELC / Fleetguard", "LITER", Decimal("250.00"), Decimal("38000")),
        ]
        prods = {}
        for code, name, cat, visc, brand, uom, min_lvl, price in prod_specs:
            p, _ = _get_or_create(
                db,
                LubricantProduct,
                {"code": code},
                {
                    "name": name,
                    "category": cat,
                    "viscosity_grade": visc,
                    "brand": brand,
                    "uom": uom,
                    "min_stock_level": min_lvl,
                    "unit_price": price,
                },
            )
            prods[code] = p

        # 6. Storages (Standar Hierarki Tambang)
        wh_main, _ = _get_or_create(
            db,
            Storage,
            {"code": "WH-MAIN"},
            {
                "name": "Main Oil & Grease Warehouse",
                "site_id": site_kpc.id,
                "storage_type": "MAIN_WAREHOUSE",
                "capacity_liters": Decimal("40000.00"),
                "location_area": "Central Logistics Yard - Tank Farm A",
            },
        )
        lb_ws01, _ = _get_or_create(
            db,
            Storage,
            {"code": "LB-WS01"},
            {
                "name": "Workshop Lube Station Bay 1",
                "site_id": site_kpc.id,
                "storage_type": "LUBE_STATION",
                "capacity_liters": Decimal("8000.00"),
                "location_area": "Heavy Equipment Workshop Bay 1-3",
            },
        )
        lt_01, _ = _get_or_create(
            db,
            Storage,
            {"code": "LT-01"},
            {
                "name": "Mobile Lube Truck LT-01",
                "site_id": site_kpc.id,
                "storage_type": "LUBE_TRUCK",
                "capacity_liters": Decimal("3500.00"),
                "location_area": "Pit North Mobile Service",
            },
        )
        lt_02, _ = _get_or_create(
            db,
            Storage,
            {"code": "LT-02"},
            {
                "name": "Mobile Lube Truck LT-02",
                "site_id": site_adro.id,
                "storage_type": "LUBE_TRUCK",
                "capacity_liters": Decimal("3500.00"),
                "location_area": "Pit South Mobile Service",
            },
        )

        # 7. Flowmeters (Dedicated per Storage + Product)
        cal_date = date.today() - timedelta(days=30)
        fm_specs = [
            # Main Warehouse bulk transfer pumps
            ("FM-WH-15W40", "Bulk Pump #1 — Engine Oil 15W-40", wh_main, prods["OIL-15W40"], "SN-WH-001", Decimal("12000.00")),
            ("FM-WH-HYD46", "Bulk Pump #2 — Hydraulic Oil VG 46", wh_main, prods["OIL-HYD46"], "SN-WH-002", Decimal("9500.00")),
            ("FM-WH-TO430", "Bulk Pump #3 — Transmission TO-4 30", wh_main, prods["OIL-TO4-30"], "SN-WH-003", Decimal("4100.00")),
            ("FM-WH-TO450", "Bulk Pump #4 — Final Drive TO-4 50", wh_main, prods["OIL-TO4-50"], "SN-WH-004", Decimal("3200.00")),
            ("FM-WH-GRS", "Grease Transfer Pump — EP-2", wh_main, prods["GRS-EP2"], "SN-WH-005", Decimal("1100.00")),
            # Workshop Lube Bay dispensing reels
            ("FM-LB-15W40", "Bay 1 Reel #1 — Engine Oil 15W-40", lb_ws01, prods["OIL-15W40"], "SN-LB-101", Decimal("5400.00")),
            ("FM-LB-HYD46", "Bay 1 Reel #2 — Hydraulic Oil VG 46", lb_ws01, prods["OIL-HYD46"], "SN-LB-102", Decimal("4250.00")),
            ("FM-LB-TO430", "Bay 2 Reel #3 — Transmission TO-4 30", lb_ws01, prods["OIL-TO4-30"], "SN-LB-103", Decimal("2180.00")),
            ("FM-LB-GRS", "Bay 2 Grease Reel — NLGI EP-2", lb_ws01, prods["GRS-EP2"], "SN-LB-104", Decimal("620.00")),
            # Lube Truck LT-01 mobile reels
            ("FM-LT01-15W40", "LT-01 Hose #1 — Engine Oil 15W-40", lt_01, prods["OIL-15W40"], "SN-LT1-01", Decimal("3100.00")),
            ("FM-LT01-HYD46", "LT-01 Hose #2 — Hydraulic Oil VG 46", lt_01, prods["OIL-HYD46"], "SN-LT1-02", Decimal("2400.00")),
            ("FM-LT01-GRS", "LT-01 Grease Gun Meter — EP-2", lt_01, prods["GRS-EP2"], "SN-LT1-03", Decimal("480.00")),
            # Lube Truck LT-02 mobile reels
            ("FM-LT02-15W40", "LT-02 Hose #1 — Engine Oil 15W-40", lt_02, prods["OIL-15W40"], "SN-LT2-01", Decimal("1850.00")),
            ("FM-LT02-HYD46", "LT-02 Hose #2 — Hydraulic Oil VG 46", lt_02, prods["OIL-HYD46"], "SN-LT2-02", Decimal("1320.00")),
        ]
        fms = {}
        for code, name, st, pr, sn, init_reading in fm_specs:
            fm, _ = _get_or_create(
                db,
                Flowmeter,
                {"code": code},
                {
                    "name": name,
                    "storage_id": st.id,
                    "product_id": pr.id,
                    "serial_number": sn,
                    "current_reading": init_reading,
                    "uom": pr.uom,
                    "last_calibrated_at": cal_date,
                },
            )
            fms[code] = fm

        # 8. Heavy Equipments (Alat Berat)
        eq_specs = [
            ("EX-201", "EXCAVATOR", "Komatsu PC2000-8", site_kpc, Decimal("14250.5"), Decimal("0.0")),
            ("EX-205", "EXCAVATOR", "Hitachi EX1200-6", site_kpc, Decimal("9820.0"), Decimal("0.0")),
            ("DT-101", "DUMP_TRUCK", "Caterpillar 777E", site_kpc, Decimal("18420.0"), Decimal("142500.0")),
            ("DT-102", "DUMP_TRUCK", "Komatsu HD785-7", site_kpc, Decimal("16110.5"), Decimal("128300.0")),
            ("DZ-301", "BULLDOZER", "Caterpillar D10T", site_kpc, Decimal("11340.0"), Decimal("0.0")),
            ("GD-401", "MOTOR_GRADER", "Caterpillar 16M", site_adro, Decimal("8450.0"), Decimal("64200.0")),
        ]
        eqs = {}
        for ucode, utype, model_name, st_site, hm, km in eq_specs:
            eq, _ = _get_or_create(
                db,
                Equipment,
                {"unit_code": ucode},
                {
                    "unit_type": utype,
                    "brand_model": model_name,
                    "site_id": st_site.id,
                    "last_hm": hm,
                    "last_km": km,
                },
            )
            eqs[ucode] = eq

        # 9. Demo Users (Password: password123)
        pwd_hash = hash_password("password123")
        user_specs = [
            ("ADM-001", "Budi Santoso", "admin@mining.co.id", "0811-5500-001", site_kpc, dept_plant, None, "ADMIN"),
            ("WH-001", "Dedi Kurniawan", "warehouse@mining.co.id", "0811-5500-002", site_kpc, dept_whse, wh_main, "WAREHOUSE"),
            ("OP-LUBE-01", "Rizky Pratama", "operator.lube@mining.co.id", "0811-5500-003", site_kpc, dept_plant, lt_01, "OPERATOR_LUBE"),
            ("OP-LUBE-02", "Arif Hidayat", "operator.bay@mining.co.id", "0811-5500-004", site_kpc, dept_plant, lb_ws01, "OPERATOR_LUBE"),
            ("SPV-001", "Agus Wibowo", "supervisor@mining.co.id", "0811-5500-005", site_kpc, dept_plant, None, "SUPERVISOR"),
        ]
        users = {}
        for emp_code, fname, email, phone, st_site, dept, assigned_st, rcode in user_specs:
            u, created = _get_or_create(
                db,
                User,
                {"email": email},
                {
                    "employee_code": emp_code,
                    "full_name": fname,
                    "phone": phone,
                    "password_hash": pwd_hash,
                    "site_id": st_site.id,
                    "department_id": dept.id,
                    "assigned_storage_id": assigned_st.id if assigned_st else None,
                },
            )
            users[email] = u
            if created:
                db.add(UserRole(user_id=u.id, role_id=roles_by_code[rcode].id, scope_site_id=st_site.id))

        db.flush()

        # 10. Seed Realistic Initial Transactions (strictly once if no GR exists yet)
        existing_gr = db.scalar(select(GoodsReceipt.id).limit(1))
        if not existing_gr:
            today = date.today()
            wh_user = users["warehouse@mining.co.id"]
            op_truck = users["operator.lube@mining.co.id"]
            op_bay = users["operator.bay@mining.co.id"]

            # 10a. Warehouse Goods Receipts into WH-MAIN
            gr_items = [
                (today - timedelta(days=5), time(8, 30), sup_pertamina, prods["OIL-15W40"], "PO-2026-0881", "DO-PTM-9011", "BULK_TANKER", 1, Decimal("8000.00"), "BCH-15W40-A1"),
                (today - timedelta(days=5), time(10, 15), sup_shell, prods["OIL-HYD46"], "PO-2026-0882", "DO-SHL-4410", "IBC_TOTE_1000L", 6, Decimal("6000.00"), "BCH-HYD46-B2"),
                (today - timedelta(days=4), time(9, 0), sup_shell, prods["OIL-TO4-30"], "PO-2026-0883", "DO-SHL-4422", "DRUM_209L", 12, Decimal("2508.00"), "BCH-TO430-C1"),
                (today - timedelta(days=4), time(11, 20), sup_shell, prods["OIL-TO4-50"], "PO-2026-0884", "DO-SHL-4423", "DRUM_209L", 8, Decimal("1672.00"), "BCH-TO450-D1"),
                (today - timedelta(days=3), time(8, 45), sup_pertamina, prods["GRS-EP2"], "PO-2026-0885", "DO-PTM-9045", "PAIL_18KG", 30, Decimal("540.00"), "BCH-GRSEP2-E1"),
                (today - timedelta(days=3), time(13, 10), sup_pertamina, prods["CLT-ELC50"], "PO-2026-0886", "DO-PTM-9046", "DRUM_209L", 6, Decimal("1254.00"), "BCH-ELC50-F1"),
            ]
            for rdate, rtime, sup, pr, po, do, pkg, cnt, qty, batch in gr_items:
                gr_num = next_gr_number(db, rdate)
                gr = GoodsReceipt(
                    receipt_number=gr_num,
                    receipt_date=rdate,
                    receipt_time=rtime,
                    shift="SHIFT_1",
                    storage_id=wh_main.id,
                    supplier_id=sup.id,
                    product_id=pr.id,
                    po_number=po,
                    do_number=do,
                    packaging_type=pkg,
                    package_count=cnt,
                    quantity=qty,
                    unit_price=pr.unit_price,
                    total_cost=qty * pr.unit_price,
                    batch_number=batch,
                    status="POSTED",
                    received_by_id=wh_user.id,
                    notes="Monthly routine receiving at Main Warehouse",
                )
                db.add(gr)
                db.flush()
                apply_stock_delta(
                    db,
                    movement_date=rdate,
                    movement_time=rtime,
                    storage_id=wh_main.id,
                    product_id=pr.id,
                    quantity_delta=qty,
                    movement_type="RECEIVING",
                    reference_type="GOODS_RECEIPT",
                    reference_id=gr.id,
                    reference_number=gr_num,
                    actor_id=wh_user.id,
                    notes=f"PO {po} / DO {do}",
                )

            # 10b. Inter-Storage Transfers via Flowmeter (WH-MAIN -> LB-WS01, LT-01, LT-02)
            trf_items = [
                (today - timedelta(days=3), time(7, 30), wh_main, lb_ws01, fms["FM-WH-15W40"], Decimal("2200.00"), wh_user, "Arif Hidayat", "Daily tank refill for Workshop Lube Bay 1"),
                (today - timedelta(days=3), time(7, 50), wh_main, lb_ws01, fms["FM-WH-HYD46"], Decimal("1800.00"), wh_user, "Arif Hidayat", "Hydraulic oil refill for Bay 1"),
                (today - timedelta(days=3), time(8, 10), wh_main, lb_ws01, fms["FM-WH-TO430"], Decimal("800.00"), wh_user, "Arif Hidayat", "Transmission oil refill for Bay 2"),
                (today - timedelta(days=3), time(8, 35), wh_main, lb_ws01, fms["FM-WH-GRS"], Decimal("180.00"), wh_user, "Arif Hidayat", "Grease drum refill for Bay 2"),
                (today - timedelta(days=2), time(6, 45), wh_main, lt_01, fms["FM-WH-15W40"], Decimal("1200.00"), op_truck, "Rizky Pratama", "Lube Truck LT-01 Shift 1 refill"),
                (today - timedelta(days=2), time(7, 5), wh_main, lt_01, fms["FM-WH-HYD46"], Decimal("900.00"), op_truck, "Rizky Pratama", "Hydraulic oil refill for LT-01"),
                (today - timedelta(days=2), time(7, 25), wh_main, lt_01, fms["FM-WH-GRS"], Decimal("110.00"), op_truck, "Rizky Pratama", "Grease EP-2 refill for LT-01 (low stock alert demo)"),
                (today - timedelta(days=2), time(9, 15), wh_main, lt_02, fms["FM-WH-15W40"], Decimal("500.00"), wh_user, "Driver LT-02", "Refill for Lube Truck LT-02 Pit South"),
            ]
            for tdate, ttime, src, dst, fm, qty, actor, rcv_name, note in trf_items:
                trf_num = next_transfer_number(db, tdate)
                fm_start = Decimal(fm.current_reading)
                fm_end = fm_start + qty
                trf = StorageTransfer(
                    transfer_number=trf_num,
                    transfer_date=tdate,
                    transfer_time=ttime,
                    shift="SHIFT_1",
                    source_storage_id=src.id,
                    destination_storage_id=dst.id,
                    source_flowmeter_id=fm.id,
                    product_id=fm.product_id,
                    expected_flowmeter_start=fm_start,
                    flowmeter_start=fm_start,
                    flowmeter_end=fm_end,
                    quantity=qty,
                    meter_gap=Decimal("0.00"),
                    operator_id=actor.id,
                    received_by_name=rcv_name,
                    status="POSTED",
                    notes=note,
                )
                db.add(trf)
                db.flush()
                apply_stock_delta(
                    db,
                    movement_date=tdate,
                    movement_time=ttime,
                    storage_id=src.id,
                    product_id=fm.product_id,
                    quantity_delta=-qty,
                    movement_type="TRANSFER_OUT",
                    reference_type="STORAGE_TRANSFER",
                    reference_id=trf.id,
                    reference_number=trf_num,
                    actor_id=actor.id,
                    flowmeter_id=fm.id,
                    flowmeter_start=fm_start,
                    flowmeter_end=fm_end,
                    notes=f"Transfer to {dst.code}",
                )
                apply_stock_delta(
                    db,
                    movement_date=tdate,
                    movement_time=ttime,
                    storage_id=dst.id,
                    product_id=fm.product_id,
                    quantity_delta=qty,
                    movement_type="TRANSFER_IN",
                    reference_type="STORAGE_TRANSFER",
                    reference_id=trf.id,
                    reference_number=trf_num,
                    actor_id=actor.id,
                    flowmeter_id=fm.id,
                    flowmeter_start=fm_start,
                    flowmeter_end=fm_end,
                    notes=f"Received from {src.code}",
                )
                fm.current_reading = fm_end

            # 10c. Lube Issues via Flowmeter to Heavy Equipment
            iss_items = [
                (today - timedelta(days=2), time(9, 20), "SHIFT_1", lb_ws01, fms["FM-LB-15W40"], eqs["DT-101"], "ENGINE", "PERIODIC_SERVICE", "WO-PS-250-01", Decimal("18432.0"), Decimal("142580.0"), Decimal("0.00"), Decimal("114.00"), op_bay, "Mechanic Andi", "PS 250 HM engine oil change for CAT 777E"),
                (today - timedelta(days=2), time(13, 45), "SHIFT_1", lb_ws01, fms["FM-LB-HYD46"], eqs["EX-201"], "HYDRAULIC", "TOP_UP", "WO-TU-201-04", Decimal("14265.0"), Decimal("0.0"), Decimal("0.00"), Decimal("85.00"), op_bay, "Mechanic Hendro", "Hydraulic tank top-up after boom hose replacement"),
                (today - timedelta(days=1), time(10, 10), "SHIFT_1", lt_01, fms["FM-LT01-15W40"], eqs["DT-102"], "ENGINE", "TOP_UP", "WO-PIT-102", Decimal("16128.0"), Decimal("128410.0"), Decimal("0.00"), Decimal("32.00"), op_truck, "Operator DT-102", "Field top-up at Pit North"),
                (today - timedelta(days=1), time(21, 30), "SHIFT_2", lt_01, fms["FM-LT01-GRS"], eqs["EX-201"], "GREASE_POINT", "TOP_UP", "WO-GRS-201", Decimal("14280.0"), Decimal("0.0"), Decimal("0.00"), Decimal("18.50"), op_truck, "Operator EX-201", "Greasing bucket pin, boom, and swing bearing"),
                (today, time(8, 15), "SHIFT_1", lt_01, fms["FM-LT01-HYD46"], eqs["DZ-301"], "HYDRAULIC", "BREAKDOWN_REPAIR", "WO-BD-301-9", Decimal("11358.0"), Decimal("0.0"), Decimal("2.50"), Decimal("64.00"), op_truck, "Mechanic Faisal", "Air bleeding and 2.5L hose purge before refilling unit"),
                (today, time(10, 40), "SHIFT_1", lb_ws01, fms["FM-LB-TO430"], eqs["DT-101"], "TRANSMISSION", "PERIODIC_SERVICE", "WO-PS-1000-02", Decimal("18450.0"), Decimal("142690.0"), Decimal("0.00"), Decimal("145.00"), op_bay, "Mechanic Andi", "PS 1000 HM transmission oil change"),
            ]
            for idate, itime, shift, st, fm, eq, comp, stype, wo, hm, km, gap, qty, op, rcv, note in iss_items:
                iss_num = next_issue_number(db, idate)
                prod = db.get(LubricantProduct, fm.product_id)
                expected_start = Decimal(fm.current_reading)
                fm_start = expected_start + gap
                fm_end = fm_start + qty
                iss = LubeIssue(
                    issue_number=iss_num,
                    issue_date=idate,
                    issue_time=itime,
                    shift=shift,
                    storage_id=st.id,
                    flowmeter_id=fm.id,
                    product_id=fm.product_id,
                    equipment_id=eq.id,
                    compartment=comp,
                    service_type=stype,
                    work_order_number=wo,
                    unit_hm=hm,
                    unit_km=km,
                    expected_flowmeter_start=expected_start,
                    flowmeter_start=fm_start,
                    flowmeter_end=fm_end,
                    quantity=qty,
                    meter_gap=gap,
                    unit_price=prod.unit_price,
                    total_cost=qty * prod.unit_price,
                    operator_id=op.id,
                    receiver_name=rcv,
                    status="POSTED",
                    notes=note,
                )
                db.add(iss)
                db.flush()
                apply_stock_delta(
                    db,
                    movement_date=idate,
                    movement_time=itime,
                    storage_id=st.id,
                    product_id=fm.product_id,
                    quantity_delta=-qty,
                    movement_type="ISSUE",
                    reference_type="LUBE_ISSUE",
                    reference_id=iss.id,
                    reference_number=iss_num,
                    actor_id=op.id,
                    flowmeter_id=fm.id,
                    flowmeter_start=fm_start,
                    flowmeter_end=fm_end,
                    notes=f"Unit {eq.unit_code} ({comp}) HM {hm}",
                )
                fm.current_reading = fm_end
                if hm > eq.last_hm:
                    eq.last_hm = hm
                if km > eq.last_km:
                    eq.last_km = km

        db.commit()
        print("Seed completed successfully (LubeFlow Mining Oil & Grease).")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
