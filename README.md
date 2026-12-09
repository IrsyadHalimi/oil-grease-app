# `oil-grease-app` (LubeFlow) — Mining Oil & Grease Management System

Full-stack web application untuk manajemen **Oil & Grease** standar operasional tambang dengan tech stack, arsitektur kode, dan template UI yang sama persis dengan `leave-app`:
- **Backend**: Python **FastAPI** + SQLAlchemy 2.0 + **PostgreSQL** + Alembic + JWT Auth (Access + Refresh Token rotation) + Dynamic RBAC (Zero Hardcoding).
- **Frontend**: **React + Vite + Tailwind CSS v4** dengan **Clarity Grid Atomic Design** (DM Sans 4 ukuran, `border: 0`, `border-radius: 0`, shadow-only elevation, ikon tunggal `lucide-react`, `NumberInput` text-mode auto-`0`, `DateInput` 1 ikon klik penuh).

## Cakupan Fitur Standar Tambang
- **Dynamic RBAC & Role Operasional**:
  - **Operator Lube (`OPERATOR_LUBE`)**: Fokus operasional lapangan di Lube Bay / Mobile Lube Truck (`LT-01`, `LB-WS01`) — Issue pelumas ke alat berat via flowmeter, Transfer antar storage via flowmeter, monitoring saldo stok & posisi totalizer.
  - **Warehouseman (`WAREHOUSE`)**: Penerimaan barang dari Supplier (Goods Receipt / GR berdasarkan PO & DO), Transfer distribusi ke Lube Station / Lube Truck, Stock Opname Adjustment & Kalibrasi Flowmeter.
  - **Supervisor (`SUPERVISOR`)**: Dashboard analitik konsumsi pelumas per unit alat berat/kompartemen/produk, monitoring stok minimum, dan deteksi anomali Meter Gap flowmeter.
  - **Admin (`ADMIN`)**: Akses penuh termasuk Master Data Tambang dan manajemen Role & Permission Matrix.
- **Penerimaan Warehouse (Goods Receipt / GR)**: Mendukung kemasan Bulk Tanker, IBC Tote 1000L, Drum 209L, Pail 20L, Pail Grease 18Kg, nomor PO/DO, Batch COA, otomatis menambah stok storage & mencatat Kartu Stok (Ledger).
- **Metode Flowmeter untuk Issue & Transfer Antar Storage**:
  - Setiap jalur pompa / nozzle di Main Warehouse, Lube Bay, maupun Mobile Lube Truck memiliki **Flowmeter** dedicated per jenis produk (mencegah kontaminasi).
  - **`Flowmeter Awal` terisi otomatis** dari angka totalizer terakhir (`current_reading`).
  - Operator input **`Flowmeter Akhir`** -> sistem menghitung volume otomatis (`Akhir - Awal`), memvalidasi kecukupan stok, memblokir angka mundur, dan mendeteksi **Meter Gap** (wajib catatan jika ada selisih totalizer).
  - Transaksi **Issue** ke Alat Berat mencatat Unit (`EX-201`, `DT-101`, `DZ-301`, dll.), Kompartemen (`ENGINE`, `HYDRAULIC`, `TRANSMISSION`, `FINAL_DRIVE`, `GREASE_POINT`, dll.), Tipe Servis (`TOP_UP`, `PERIODIC_SERVICE`, `BREAKDOWN_REPAIR`, `FLUSHING`), Work Order, serta auto-update **HM / KM** unit.
  - Transaksi **Transfer Antar Storage** (misal `WH-MAIN -> LB-WS01` / `LT-01`) mengurangi stok asal dan menambah stok tujuan secara atomik dengan pencatatan `TRANSFER_OUT` & `TRANSFER_IN` pada Kartu Stok.
  - Dukungan **Void Reversal** aman yang mengembalikan saldo stok (dan rollback totalizer jika merupakan transaksi terakhir pada flowmeter tsb).
- **Saldo Stok, Kalibrasi Flowmeter & Immutable Stock Ledger (Kartu Stok)**.
- **Server-Side Pagination**: Seluruh endpoint memakai `PaginatedResponse`.

## Cara Menjalankan

### 1. Jalankan PostgreSQL (via Docker atau PostgreSQL lokal)
```bash
cd D:\newprojects\oil-grease-app
docker compose up -d
```
*(Jika memakai PostgreSQL lokal di `localhost:5432`, cukup buat database `oil_grease_app` dan sesuaikan `backend/.env`.)*

### 2. Jalankan Migrasi Alembic, Seeder & Backend FastAPI
```bash
cd D:\newprojects\oil-grease-app\backend
python -m venv .venv
.venv\Scripts\activate
copy .env.example .env
pip install -r requirements.txt
alembic upgrade head
python -m app.db.seed
uvicorn app.main:app --reload --port 8000
```
Dokumentasi API otomatis tersedia di `http://localhost:8000/docs`.

### 3. Jalankan Frontend React
```bash
cd D:\newprojects\oil-grease-app\frontend
copy .env.example .env
npm.cmd install
npm.cmd run dev
```

### Akun Demo (Seeder)
Password semua akun demo: `password123`
- **Operator Lube (Lube Truck LT-01)**: `operator.lube@mining.co.id`
- **Operator Lube (Workshop Lube Bay 1)**: `operator.bay@mining.co.id`
- **Warehouseman**: `warehouse@mining.co.id`
- **Supervisor**: `supervisor@mining.co.id`
- **Admin**: `admin@mining.co.id`
