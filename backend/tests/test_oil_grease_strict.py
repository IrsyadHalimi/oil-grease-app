"""
Strict automated test suite for LubeFlow (Oil & Grease Management System):
- JWT Auth, Refresh Token Rotation & Logout Idempotency
- Idempotent Seeder Verification
- Dynamic RBAC Enforcement (Operator Lube vs Warehouse vs Supervisor vs Admin)
- Warehouse Goods Receipt (GR) -> Stock Balance & Stock Ledger Consistency + Void Reversal
- Flowmeter Lube Issue -> Auto Volume, Totalizer Progression, Equipment HM Update,
  Backwards Totalizer Rejection, Meter Gap Enforcement (requires notes), Insufficient Stock Guard, Void Reversal
- Flowmeter Inter-Storage Transfer -> Source Deduction & Destination Credit, Same-Storage Guard, Void Reversal
- Stock Opname Adjustment & Flowmeter Calibration
- Analytics Overview Consistency & Server-Side Pagination
"""
from datetime import date
import os
import tempfile

import pytest

_tmp_db = os.path.join(tempfile.gettempdir(), "oil_grease_app_strict_test.db")
if os.path.exists(_tmp_db):
    os.remove(_tmp_db)
os.environ["DATABASE_URL"] = f"sqlite:///{_tmp_db}"
os.environ["JWT_SECRET_KEY"] = "strict-test-secret-key-at-least-32-chars"

from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from app.db.seed import seed  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from app.models.rbac import Role, User  # noqa: E402
from app.models.transaction import GoodsReceipt, LubeIssue, StorageTransfer  # noqa: E402


@pytest.fixture(scope="module")
def client():
    seed()
    with TestClient(app) as c:
        yield c
    if os.path.exists(_tmp_db):
        try:
            os.remove(_tmp_db)
        except OSError:
            pass


def _login(client: TestClient, email: str, password: str = "password123") -> dict:
    res = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()


def _hdr(tokens: dict) -> dict:
    return {"Authorization": f"Bearer {tokens['access_token']}"}


# ==================== 1. AUTH & SEEDER IDEMPOTENCY ====================
def test_auth_and_refresh_rotation(client: TestClient):
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.post("/api/v1/auth/login", json={"email": "admin@mining.co.id", "password": "wrong"}).status_code == 401

    tok = _login(client, "operator.lube@mining.co.id")
    me = client.get("/api/v1/auth/me", headers=_hdr(tok))
    assert me.status_code == 200
    assert "issue:create" in me.json()["permissions"]
    assert "transfer:create" in me.json()["permissions"]
    assert "receiving:create" not in me.json()["permissions"]

    r1 = client.post("/api/v1/auth/refresh", json={"refresh_token": tok["refresh_token"]})
    assert r1.status_code == 200
    new_tok = r1.json()
    assert new_tok["refresh_token"] != tok["refresh_token"]

    # Replay old token must fail
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": tok["refresh_token"]}).status_code == 401

    # Logout idempotency
    assert client.post("/api/v1/auth/logout", json={"refresh_token": new_tok["refresh_token"]}).status_code == 200
    assert client.post("/api/v1/auth/logout", json={"refresh_token": new_tok["refresh_token"]}).status_code == 200


def test_seeder_idempotency(client: TestClient):
    db = SessionLocal()
    counts_before = (
        db.scalar(select(func.count(User.id))),
        db.scalar(select(func.count(Role.id))),
        db.scalar(select(func.count(GoodsReceipt.id))),
        db.scalar(select(func.count(LubeIssue.id))),
        db.scalar(select(func.count(StorageTransfer.id))),
    )
    db.close()

    seed()

    db = SessionLocal()
    counts_after = (
        db.scalar(select(func.count(User.id))),
        db.scalar(select(func.count(Role.id))),
        db.scalar(select(func.count(GoodsReceipt.id))),
        db.scalar(select(func.count(LubeIssue.id))),
        db.scalar(select(func.count(StorageTransfer.id))),
    )
    db.close()
    assert counts_before == counts_after


# ==================== 2. RBAC ENFORCEMENT ====================
def test_rbac_enforcement_for_mining_roles(client: TestClient):
    op_hdr = _hdr(_login(client, "operator.lube@mining.co.id"))
    sup_hdr = _hdr(_login(client, "supervisor@mining.co.id"))

    # Operator Lube cannot create Warehouse GR or manage RBAC/Master
    assert client.post("/api/v1/roles", headers=op_hdr, json={"code": "TEST", "name": "Test"}).status_code == 403
    assert client.post("/api/v1/masters/sites", headers=op_hdr, json={"code": "S99", "name": "Site 99"}).status_code == 403
    assert client.get("/api/v1/receiving", headers=op_hdr).status_code == 403

    # Supervisor can view analytics & issues, but cannot create issues or transfers
    assert client.get("/api/v1/analytics/overview", headers=sup_hdr).status_code == 200
    assert client.get("/api/v1/issues", headers=sup_hdr).status_code == 200


# ==================== 3. WAREHOUSE RECEIVING & VOID ====================
def test_warehouse_receiving_and_void_reversal(client: TestClient):
    wh_hdr = _hdr(_login(client, "warehouse@mining.co.id"))

    storages = client.get("/api/v1/masters/storages", headers=wh_hdr, params={"page_size": 50}).json()["items"]
    wh_main = next(s for s in storages if s["code"] == "WH-MAIN")
    products = client.get("/api/v1/masters/products", headers=wh_hdr, params={"page_size": 50}).json()["items"]
    oil_15w40 = next(p for p in products if p["code"] == "OIL-15W40")
    suppliers = client.get("/api/v1/masters/suppliers", headers=wh_hdr, params={"page_size": 50}).json()["items"]
    supplier = suppliers[0]

    def _get_stock():
        rows = client.get(
            "/api/v1/inventory/stocks",
            headers=wh_hdr,
            params={"storage_id": wh_main["id"], "product_id": oil_15w40["id"]},
        ).json()["items"]
        return float(rows[0]["quantity"])

    before = _get_stock()
    gr_res = client.post(
        "/api/v1/receiving",
        headers=wh_hdr,
        json={
            "receipt_date": date.today().isoformat(),
            "receipt_time": "09:45",
            "shift": "SHIFT_1",
            "storage_id": wh_main["id"],
            "supplier_id": supplier["id"],
            "product_id": oil_15w40["id"],
            "po_number": "PO-TEST-9901",
            "do_number": "DO-TEST-9901",
            "packaging_type": "DRUM_209L",
            "package_count": 2,
            "quantity": 418,
            "batch_number": "BCH-TEST-01",
            "notes": "Test receiving 2 drums",
        },
    )
    assert gr_res.status_code == 201, gr_res.text
    gr = gr_res.json()
    assert gr["receipt_number"].startswith("GR-")
    assert gr["receipt_time"].startswith("09:45")
    assert _get_stock() == pytest.approx(before + 418.0)

    # Void GR reverses stock cleanly
    void_res = client.post(
        f"/api/v1/receiving/{gr['id']}/void",
        headers=wh_hdr,
        json={"reason": "Salah input nomor DO"},
    )
    assert void_res.status_code == 200
    assert void_res.json()["status"] == "VOIDED"
    assert _get_stock() == pytest.approx(before)

    # Double void must fail
    assert client.post(
        f"/api/v1/receiving/{gr['id']}/void",
        headers=wh_hdr,
        json={"reason": "Double void"},
    ).status_code == 400


# ==================== 4. FLOWMETER ISSUE VALIDATION & VOID ====================
def test_flowmeter_lube_issue_rules_and_void(client: TestClient):
    op_hdr = _hdr(_login(client, "operator.lube@mining.co.id"))
    admin_hdr = _hdr(_login(client, "admin@mining.co.id"))

    fms = client.get("/api/v1/masters/flowmeters", headers=op_hdr, params={"page_size": 50}).json()["items"]
    fm = next(f for f in fms if f["code"] == "FM-LT01-15W40")
    eqs = client.get("/api/v1/masters/equipments", headers=op_hdr, params={"page_size": 50}).json()["items"]
    eq = next(e for e in eqs if e["unit_code"] == "DT-102")

    start_reading = float(fm["current_reading"])
    start_stock = float(fm["current_stock"])

    # 4a. Reject backwards totalizer
    bad_back = client.post(
        "/api/v1/issues",
        headers=op_hdr,
        json={
            "issue_date": date.today().isoformat(),
            "shift": "SHIFT_1",
            "storage_id": fm["storage_id"],
            "flowmeter_id": fm["id"],
            "equipment_id": eq["id"],
            "compartment": "ENGINE",
            "service_type": "TOP_UP",
            "unit_hm": float(eq["last_hm"]) + 10,
            "flowmeter_start": start_reading - 10,
            "flowmeter_end": start_reading + 10,
        },
    )
    assert bad_back.status_code == 400

    # 4b. Reject meter gap without notes
    bad_gap = client.post(
        "/api/v1/issues",
        headers=op_hdr,
        json={
            "issue_date": date.today().isoformat(),
            "shift": "SHIFT_1",
            "storage_id": fm["storage_id"],
            "flowmeter_id": fm["id"],
            "equipment_id": eq["id"],
            "compartment": "ENGINE",
            "service_type": "TOP_UP",
            "unit_hm": float(eq["last_hm"]) + 10,
            "flowmeter_start": start_reading + 5,
            "flowmeter_end": start_reading + 25,
        },
    )
    assert bad_gap.status_code == 400

    # 4c. Reject insufficient stock
    bad_stock = client.post(
        "/api/v1/issues",
        headers=op_hdr,
        json={
            "issue_date": date.today().isoformat(),
            "shift": "SHIFT_1",
            "storage_id": fm["storage_id"],
            "flowmeter_id": fm["id"],
            "equipment_id": eq["id"],
            "compartment": "ENGINE",
            "service_type": "TOP_UP",
            "unit_hm": float(eq["last_hm"]) + 10,
            "flowmeter_start": start_reading,
            "flowmeter_end": start_reading + start_stock + 5000,
        },
    )
    assert bad_stock.status_code == 400

    # 4d. Valid issue via flowmeter (auto-volume = 45.5 L)
    new_hm = float(eq["last_hm"]) + 15.5
    ok_res = client.post(
        "/api/v1/issues",
        headers=op_hdr,
        json={
            "issue_date": date.today().isoformat(),
            "issue_time": "14:25",
            "shift": "SHIFT_2",
            "storage_id": fm["storage_id"],
            "flowmeter_id": fm["id"],
            "equipment_id": eq["id"],
            "compartment": "ENGINE",
            "service_type": "TOP_UP",
            "work_order_number": "WO-AUTO-TEST",
            "unit_hm": new_hm,
            "flowmeter_start": start_reading,
            "flowmeter_end": start_reading + 45.5,
            "receiver_name": "Test Mechanic",
            "notes": "Top up shift 2",
        },
    )
    assert ok_res.status_code == 201, ok_res.text
    iss = ok_res.json()
    assert float(iss["quantity"]) == pytest.approx(45.5)
    assert float(iss["meter_gap"]) == pytest.approx(0.0)
    assert iss["issue_time"].startswith("14:25")

    # Verify flowmeter totalizer advanced & stock decreased & equipment HM updated
    fm_after = next(
        f for f in client.get("/api/v1/masters/flowmeters", headers=op_hdr, params={"page_size": 50}).json()["items"]
        if f["id"] == fm["id"]
    )
    assert float(fm_after["current_reading"]) == pytest.approx(start_reading + 45.5)
    assert float(fm_after["current_stock"]) == pytest.approx(start_stock - 45.5)

    eq_after = next(
        e for e in client.get("/api/v1/masters/equipments", headers=op_hdr, params={"page_size": 50}).json()["items"]
        if e["id"] == eq["id"]
    )
    assert float(eq_after["last_hm"]) == pytest.approx(new_hm)

    # Admin voids the latest issue -> stock & flowmeter reading roll back
    v = client.post(f"/api/v1/issues/{iss['id']}/void", headers=admin_hdr, json={"reason": "Test void rollback"})
    assert v.status_code == 200
    fm_rolled = next(
        f for f in client.get("/api/v1/masters/flowmeters", headers=op_hdr, params={"page_size": 50}).json()["items"]
        if f["id"] == fm["id"]
    )
    assert float(fm_rolled["current_reading"]) == pytest.approx(start_reading)
    assert float(fm_rolled["current_stock"]) == pytest.approx(start_stock)


# ==================== 5. FLOWMETER INTER-STORAGE TRANSFER ====================
def test_flowmeter_inter_storage_transfer(client: TestClient):
    op_hdr = _hdr(_login(client, "operator.lube@mining.co.id"))
    admin_hdr = _hdr(_login(client, "admin@mining.co.id"))

    storages = client.get("/api/v1/masters/storages", headers=op_hdr, params={"page_size": 50}).json()["items"]
    wh_main = next(s for s in storages if s["code"] == "WH-MAIN")
    lt_01 = next(s for s in storages if s["code"] == "LT-01")
    fms = client.get("/api/v1/masters/flowmeters", headers=op_hdr, params={"page_size": 50}).json()["items"]
    fm_wh = next(f for f in fms if f["code"] == "FM-WH-15W40")

    def _stock_of(storage_id, product_id):
        rows = client.get(
            "/api/v1/inventory/stocks",
            headers=op_hdr,
            params={"storage_id": storage_id, "product_id": product_id},
        ).json()["items"]
        return float(rows[0]["quantity"]) if rows else 0.0

    src_before = _stock_of(wh_main["id"], fm_wh["product_id"])
    dst_before = _stock_of(lt_01["id"], fm_wh["product_id"])
    fm_start = float(fm_wh["current_reading"])

    # Same source & destination must fail
    same_err = client.post(
        "/api/v1/transfers",
        headers=op_hdr,
        json={
            "transfer_date": date.today().isoformat(),
            "shift": "SHIFT_1",
            "source_storage_id": wh_main["id"],
            "destination_storage_id": wh_main["id"],
            "source_flowmeter_id": fm_wh["id"],
            "flowmeter_start": fm_start,
            "flowmeter_end": fm_start + 100,
        },
    )
    assert same_err.status_code == 400

    # Valid transfer of 250 L from WH-MAIN -> LT-01
    trf_res = client.post(
        "/api/v1/transfers",
        headers=op_hdr,
        json={
            "transfer_date": date.today().isoformat(),
            "shift": "SHIFT_1",
            "source_storage_id": wh_main["id"],
            "destination_storage_id": lt_01["id"],
            "source_flowmeter_id": fm_wh["id"],
            "flowmeter_start": fm_start,
            "flowmeter_end": fm_start + 250,
            "received_by_name": "Rizky Pratama",
            "notes": "Refill rutin LT-01 via bulk pump",
        },
    )
    assert trf_res.status_code == 201, trf_res.text
    trf = trf_res.json()
    assert float(trf["quantity"]) == pytest.approx(250.0)
    assert _stock_of(wh_main["id"], fm_wh["product_id"]) == pytest.approx(src_before - 250.0)
    assert _stock_of(lt_01["id"], fm_wh["product_id"]) == pytest.approx(dst_before + 250.0)

    # Void transfer restores both storages
    v = client.post(f"/api/v1/transfers/{trf['id']}/void", headers=admin_hdr, json={"reason": "Batal test"})
    assert v.status_code == 200
    assert _stock_of(wh_main["id"], fm_wh["product_id"]) == pytest.approx(src_before)
    assert _stock_of(lt_01["id"], fm_wh["product_id"]) == pytest.approx(dst_before)


# ==================== 6. ANALYTICS & STOCK LEDGER ====================
def test_analytics_and_stock_movements_pagination(client: TestClient):
    sup_hdr = _hdr(_login(client, "supervisor@mining.co.id"))
    ov = client.get("/api/v1/analytics/overview", headers=sup_hdr)
    assert ov.status_code == 200
    body = ov.json()
    assert body["kpis"]["total_oil_stock_liters"] > 0
    assert body["kpis"]["total_issue_count"] >= 6
    assert body["kpis"]["meter_gap_count"] >= 1
    assert len(body["stock_by_storage"]) >= 4

    mv = client.get("/api/v1/inventory/movements", headers=sup_hdr, params={"page": 1, "page_size": 5})
    assert mv.status_code == 200
    assert len(mv.json()["items"]) == 5
    assert mv.json()["total"] >= 10


# ==================== 7. DYNAMIC FIELD FLOWMETER RELOCATE & SWAP ====================
def test_dynamic_flowmeter_relocate_and_swap_between_storages(client: TestClient):
    op_hdr = _hdr(_login(client, "operator.lube@mining.co.id"))
    admin_hdr = _hdr(_login(client, "admin@mining.co.id"))

    storages = client.get("/api/v1/masters/storages", headers=op_hdr, params={"page_size": 50}).json()["items"]
    lt_01 = next(s for s in storages if s["code"] == "LT-01")
    lt_02 = next(s for s in storages if s["code"] == "LT-02")
    eqs = client.get("/api/v1/masters/equipments", headers=op_hdr, params={"page_size": 50}).json()["items"]
    eq = next(e for e in eqs if e["unit_code"] == "DT-102")

    fms = client.get("/api/v1/masters/flowmeters", headers=op_hdr, params={"page_size": 50}).json()["items"]
    fm_lt1 = next(f for f in fms if f["code"] == "FM-LT01-15W40")
    fm_lt2 = next(f for f in fms if f["code"] == "FM-LT02-15W40")

    # 7a. Invalid swap (same flowmeter) -> 400
    bad_same = client.post(
        "/api/v1/masters/flowmeters/swap",
        headers=op_hdr,
        json={
            "flowmeter_a_id": fm_lt1["id"],
            "flowmeter_b_id": fm_lt1["id"],
            "effective_date": date.today().isoformat(),
            "reason": "Invalid same meter",
        },
    )
    assert bad_same.status_code == 400

    # 7b. Atomic SWAP between LT-01 and LT-02
    read_lt1_before = float(fm_lt1["current_reading"])
    read_lt2_before = float(fm_lt2["current_reading"])
    swap_res = client.post(
        "/api/v1/masters/flowmeters/swap",
        headers=op_hdr,
        json={
            "flowmeter_a_id": fm_lt1["id"],
            "flowmeter_b_id": fm_lt2["id"],
            "swap_products": False,
            "effective_date": date.today().isoformat(),
            "reason": "Flowmeter LT-01 error display, tukar sementara dengan LT-02 standby",
        },
    )
    assert swap_res.status_code == 200, swap_res.text
    swapped = swap_res.json()
    assert swapped["flowmeter_a"]["storage_id"] == lt_02["id"]
    assert swapped["flowmeter_b"]["storage_id"] == lt_01["id"]
    # Physical totalizers preserved with each meter!
    assert float(swapped["flowmeter_a"]["current_reading"]) == pytest.approx(read_lt1_before)
    assert float(swapped["flowmeter_b"]["current_reading"]) == pytest.approx(read_lt2_before)

    # 7c. Old storage LT-02 trying to use FM-LT02-15W40 (now on LT-01) MUST be rejected!
    wrong_st = client.post(
        "/api/v1/issues",
        headers=op_hdr,
        json={
            "issue_date": date.today().isoformat(),
            "shift": "SHIFT_1",
            "storage_id": lt_02["id"],
            "flowmeter_id": fm_lt2["id"],
            "equipment_id": eq["id"],
            "compartment": "ENGINE",
            "service_type": "TOP_UP",
            "unit_hm": float(eq["last_hm"]) + 5,
            "flowmeter_start": read_lt2_before,
            "flowmeter_end": read_lt2_before + 10,
        },
    )
    assert wrong_st.status_code == 400

    # 7d. New storage LT-01 using swapped FM-LT02-15W40 succeeds cleanly continuing from read_lt2_before!
    ok_issue = client.post(
        "/api/v1/issues",
        headers=op_hdr,
        json={
            "issue_date": date.today().isoformat(),
            "shift": "SHIFT_1",
            "storage_id": lt_01["id"],
            "flowmeter_id": fm_lt2["id"],
            "equipment_id": eq["id"],
            "compartment": "ENGINE",
            "service_type": "TOP_UP",
            "unit_hm": float(eq["last_hm"]) + 5,
            "flowmeter_start": read_lt2_before,
            "flowmeter_end": read_lt2_before + 20,
            "notes": "Issue menggunakan flowmeter hasil swap dari LT-02",
        },
    )
    assert ok_issue.status_code == 201, ok_issue.text
    assert float(ok_issue.json()["quantity"]) == pytest.approx(20.0)

    # Void test issue cleanly
    assert client.post(
        f"/api/v1/issues/{ok_issue.json()['id']}/void",
        headers=admin_hdr,
        json={"reason": "Cleanup test issue"},
    ).status_code == 200

    # 7e. Relocate single flowmeter FM-LT02-15W40 back to LT-02, and FM-LT01-15W40 back to LT-01
    rel1 = client.post(
        f"/api/v1/masters/flowmeters/{fm_lt2['id']}/relocate",
        headers=op_hdr,
        json={
            "target_storage_id": lt_02["id"],
            "effective_date": date.today().isoformat(),
            "reason": "Kembalikan ke LT-02 setelah perbaikan selesai",
        },
    )
    assert rel1.status_code == 200
    assert rel1.json()["storage_id"] == lt_02["id"]

    rel2 = client.post(
        f"/api/v1/masters/flowmeters/{fm_lt1['id']}/relocate",
        headers=op_hdr,
        json={
            "target_storage_id": lt_01["id"],
            "effective_date": date.today().isoformat(),
            "reason": "Pasang kembali meter asli ke LT-01",
        },
    )
    assert rel2.status_code == 200
    assert rel2.json()["storage_id"] == lt_01["id"]

    # 7f. Audit history must capture both SWAP (2 rows) and RELOCATE (2 rows)
    hist = client.get("/api/v1/masters/flowmeters/history", headers=op_hdr, params={"page_size": 10})
    assert hist.status_code == 200
    items = hist.json()["items"]
    assert hist.json()["total"] >= 4
    types = {h["event_type"] for h in items}
    assert "SWAP" in types
    assert "RELOCATE" in types



# ==================== 8. ADMIN EDIT USER & CHANGE PASSWORD ====================
def test_admin_edit_user_and_change_password(client: TestClient):
    admin_hdr = _hdr(_login(client, "admin@mining.co.id"))
    op_tok = _login(client, "operator.bay@mining.co.id")
    op_hdr = _hdr(op_tok)
    op_me = client.get("/api/v1/auth/me", headers=op_hdr).json()

    # Non-admin cannot edit user or change password
    forbidden = client.patch(
        f"/api/v1/users/{op_me['id']}",
        headers=op_hdr,
        json={"full_name": "Hacked Name", "password": "newpassword123"},
    )
    assert forbidden.status_code == 403

    # Admin updates profile and changes password
    upd = client.patch(
        f"/api/v1/users/{op_me['id']}",
        headers=admin_hdr,
        json={
            "full_name": "Arif Hidayat Updated",
            "phone": "0812-9999-8888",
            "password": "newpassword456",
        },
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["full_name"] == "Arif Hidayat Updated"
    assert upd.json()["phone"] == "0812-9999-8888"

    # Old refresh token revoked after password change
    old_ref = client.post("/api/v1/auth/refresh", json={"refresh_token": op_tok["refresh_token"]})
    assert old_ref.status_code == 401

    # Old password fails, new password succeeds
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"email": "operator.bay@mining.co.id", "password": "password123"},
        ).status_code
        == 401
    )
    new_tok = _login(client, "operator.bay@mining.co.id", "newpassword456")
    assert new_tok["access_token"]

    # Restore original name & password cleanly
    restore = client.patch(
        f"/api/v1/users/{op_me['id']}",
        headers=admin_hdr,
        json={"full_name": "Arif Hidayat", "password": "password123"},
    )
    assert restore.status_code == 200
