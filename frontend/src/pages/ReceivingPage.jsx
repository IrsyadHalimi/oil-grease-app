import { useEffect, useMemo, useState } from 'react';
import { Ban, PackagePlus, Plus, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Badge,
  Button,
  DateInput,
  Heading,
  Icon,
  NumberInput,
  Surface,
  Text,
  TextInput,
  Textarea,
  TimeInput,
} from '../components/atoms';
import { FormField, Pagination, SearchInput, SearchableSelect } from '../components/molecules';
import { DataTable } from '../components/organisms';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../context/ConfirmContext';
import { useToast } from '../context/ToastContext';
import { useDebounce } from '../hooks/useDebounce';
import { usePaginatedQuery } from '../hooks/usePaginatedQuery';
import {
  PACKAGING_OPTIONS,
  SHIFT_OPTIONS,
  STORAGE_TYPE_LABELS,
  formatCurrency,
  formatQty,
  formatTime,
  getStatusBadgeVariant,
  nowTimeISO,
  todayISO,
} from '../utils/format';

export function ReceivingPage({ initialSearch = '', searchNonce = 0 }) {
  const { hasPermission } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const canCreate = hasPermission('receiving:create');
  const canVoid = hasPermission('receiving:void');

  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState(initialSearch);
  const [filterStorage, setFilterStorage] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    if (searchNonce > 0 && initialSearch) {
      setSearch(initialSearch);
    }
  }, [initialSearch, searchNonce]);

  const [storages, setStorages] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [products, setProducts] = useState([]);

  useEffect(() => {
    Promise.all([
      apiRequest('/masters/storages', { params: { page_size: 100 } }),
      apiRequest('/masters/suppliers', { params: { page_size: 100 } }),
      apiRequest('/masters/products', { params: { page_size: 100 } }),
    ])
      .then(([st, sup, pr]) => {
        setStorages(st.items || []);
        setSuppliers(sup.items || []);
        setProducts(pr.items || []);
      })
      .catch((err) => toast.error(err.message || 'Failed to load receiving master data.'));
  }, [toast]);

  const queryParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      storage_id: filterStorage || undefined,
      status: filterStatus || undefined,
    }),
    [debouncedSearch, filterStorage, filterStatus]
  );

  const { items, total, page, pageSize, totalPages, setPage, loading, refetch } = usePaginatedQuery(
    '/receiving',
    { params: queryParams, pageSize: 10 }
  );

  // Form State
  const [form, setForm] = useState({
    receipt_date: todayISO(),
    receipt_time: nowTimeISO(),
    shift: 'SHIFT_1',
    storage_id: '',
    supplier_id: '',
    product_id: '',
    po_number: '',
    do_number: '',
    packaging_type: 'DRUM_209L',
    package_count: '1',
    quantity: '209',
    unit_price: '0',
    batch_number: '',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  // Auto-select Main Warehouse default when opening form
  useEffect(() => {
    if (storages.length > 0 && !form.storage_id) {
      const mainWh = storages.find((s) => s.storage_type === 'MAIN_WAREHOUSE') || storages[0];
      setForm((p) => ({ ...p, storage_id: mainWh.id }));
    }
  }, [storages, form.storage_id]);

  const selectedProduct = products.find((p) => p.id === form.product_id);

  const handleProductChange = (prodId) => {
    const pr = products.find((p) => p.id === prodId);
    setForm((p) => ({
      ...p,
      product_id: prodId,
      unit_price: pr ? String(Number(pr.unit_price)) : '0',
      packaging_type: pr?.uom === 'KG' ? 'PAIL_18KG' : p.packaging_type,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.storage_id || !form.supplier_id || !form.product_id) {
      toast.warning('Please select a Destination Storage, Supplier, and Product first.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/receiving', {
        method: 'POST',
        body: {
          receipt_date: form.receipt_date,
          receipt_time: form.receipt_time || nowTimeISO(),
          shift: form.shift,
          storage_id: form.storage_id,
          supplier_id: form.supplier_id,
          product_id: form.product_id,
          po_number: form.po_number,
          do_number: form.do_number,
          packaging_type: form.packaging_type,
          package_count: Number(form.package_count || 1),
          quantity: Number(form.quantity || 0),
          unit_price: Number(form.unit_price || 0),
          batch_number: form.batch_number || null,
          notes: form.notes || null,
        },
      });
      setShowForm(false);
      setForm((p) => ({
        ...p,
        receipt_time: nowTimeISO(),
        po_number: '',
        do_number: '',
        batch_number: '',
        notes: '',
      }));
      toast.success('Goods receipt posted and stock updated.');
      refetch();
    } catch (err) {
      toast.error(err.message || 'Failed to save goods receipt.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoid = async (row) => {
    const ok = await confirm({
      title: `Void Receipt ${row.receipt_number}?`,
      message: `Stock balance at ${row.storage_code} will be deducted by ${formatQty(row.quantity, row.uom)}. This action is recorded in the Stock Ledger.`,
      confirmLabel: 'Yes, Void GR',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/receiving/${row.id}/void`, {
        method: 'POST',
        body: { reason: 'Voided by admin/warehouse via app' },
      });
      toast.success(`Goods receipt ${row.receipt_number} has been voided.`);
      refetch();
    } catch (err) {
      toast.error(err.message || 'Failed to void goods receipt.');
    }
  };

  const storageOpts = storages.map((s) => ({
    value: s.id,
    label: `${s.code} — ${s.name}`,
    description: STORAGE_TYPE_LABELS[s.storage_type] || s.storage_type,
  }));
  const supplierOpts = suppliers.map((s) => ({
    value: s.id,
    label: s.name,
    description: s.code,
  }));
  const productOpts = products.map((p) => ({
    value: p.id,
    label: `${p.code} — ${p.name}`,
    description: `${p.viscosity_grade} • ${p.uom}`,
  }));

  const estTotal = Number(form.quantity || 0) * Number(form.unit_price || 0);

  const columns = [
    {
      key: 'receipt_number',
      label: 'GR Number / Date & Time',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.receipt_number}</div>
          <div className="text-[12px] text-ink-muted">
            {r.receipt_date} {formatTime(r.receipt_time)} &bull; {r.shift}
          </div>
        </div>
      ),
    },
    {
      key: 'storage_code',
      label: 'Destination Warehouse',
      render: (_, r) => (
        <div>
          <div className="font-bold text-brand">{r.storage_code}</div>
          <div className="text-[12px] text-ink-muted">{r.storage_name}</div>
        </div>
      ),
    },
    {
      key: 'product_code',
      label: 'Oil / Grease Product',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.product_code}</div>
          <div className="text-[12px] text-ink-muted">{r.product_name}</div>
        </div>
      ),
    },
    {
      key: 'po_number',
      label: 'Supplier / PO / DO',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.supplier_name}</div>
          <div className="text-[12px] text-ink-muted">
            PO: {r.po_number} &bull; DO: {r.do_number}
          </div>
        </div>
      ),
    },
    {
      key: 'quantity',
      label: 'Volume / Packaging',
      render: (_, r) => (
        <div>
          <div className="font-bold text-brand">{formatQty(r.quantity, r.uom)}</div>
          <div className="text-[12px] text-ink-muted">
            {r.package_count}x {r.packaging_type}
          </div>
        </div>
      ),
    },
    {
      key: 'total_cost',
      label: 'Total Value',
      render: (val) => <span className="font-bold">{formatCurrency(val)}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (val) => <Badge variant={getStatusBadgeVariant(val)}>{val}</Badge>,
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (_, r) =>
        canVoid && r.status === 'POSTED' ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleVoid(r)}
            leftIcon={<Icon as={Ban} size={13} className="text-danger" />}
            className="text-danger"
          >
            Void
          </Button>
        ) : (
          <span className="text-[12px] text-ink-muted">{r.received_by_name}</span>
        ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Toolbar */}
      <Surface elevation="sm" className="p-4 flex flex-wrap items-center justify-between gap-3 relative z-20">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search GR number, PO, DO, Batch..."
            className="w-full sm:w-[260px]"
          />
          <div className="w-full sm:w-[220px]">
            <SearchableSelect
              options={storageOpts}
              value={filterStorage}
              onChange={setFilterStorage}
              placeholder="All Storages"
            />
          </div>
          <div className="w-full sm:w-[160px]">
            <SearchableSelect
              options={[
                { value: 'POSTED', label: 'POSTED' },
                { value: 'VOIDED', label: 'VOIDED' },
              ]}
              value={filterStatus}
              onChange={setFilterStatus}
              placeholder="All Statuses"
            />
          </div>
        </div>

        {canCreate && (
          <Button
            variant={showForm ? 'white' : 'primary'}
            onClick={() => setShowForm((v) => !v)}
            leftIcon={<Icon as={showForm ? X : Plus} size="sm" />}
          >
            {showForm ? 'Close Form' : 'New Goods Receipt (GR)'}
          </Button>
        )}
      </Surface>

      {/* Goods Receipt Form */}
      {showForm && canCreate && (
        <Surface elevation="md" className="p-5 sm:p-6 flex flex-col gap-5 relative z-10">
          <div className="flex items-center gap-2">
            <Icon as={PackagePlus} size="md" className="text-brand" />
            <div>
              <Heading as="h2" size="lg">
                Warehouse Receiving Form (Goods Receipt)
              </Heading>
              <Text size="sm" tone="muted">
                Destination storage stock will increase automatically and be recorded in the Stock Ledger.
              </Text>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <FormField label="Receipt Date" required>
              <DateInput
                value={form.receipt_date}
                onChange={(e) => setForm((p) => ({ ...p, receipt_date: e.target.value }))}
                required
              />
            </FormField>

            <FormField label="Receipt Time" required>
              <TimeInput
                value={form.receipt_time}
                onChange={(e) => setForm((p) => ({ ...p, receipt_time: e.target.value }))}
                required
              />
            </FormField>

            <FormField label="Shift" required>
              <SearchableSelect
                options={SHIFT_OPTIONS}
                value={form.shift}
                onChange={(val) => setForm((p) => ({ ...p, shift: val || 'SHIFT_1' }))}
                placeholder="Select Shift"
              />
            </FormField>

            <FormField label="Destination Storage / Warehouse" required>
              <SearchableSelect
                options={storageOpts}
                value={form.storage_id}
                onChange={(val) => setForm((p) => ({ ...p, storage_id: val }))}
                placeholder="Select Main Warehouse"
              />
            </FormField>

            <FormField label="Supplier / Vendor" required>
              <SearchableSelect
                options={supplierOpts}
                value={form.supplier_id}
                onChange={(val) => setForm((p) => ({ ...p, supplier_id: val }))}
                placeholder="Select Supplier"
              />
            </FormField>

            <FormField label="Oil / Grease Product" required>
              <SearchableSelect
                options={productOpts}
                value={form.product_id}
                onChange={handleProductChange}
                placeholder="Select Lubricant Product"
              />
            </FormField>

            <FormField label="Packaging Type" required>
              <SearchableSelect
                options={PACKAGING_OPTIONS}
                value={form.packaging_type}
                onChange={(val) => setForm((p) => ({ ...p, packaging_type: val || 'DRUM_209L' }))}
                placeholder="Select Packaging"
              />
            </FormField>

            <FormField label="PO Number" required>
              <TextInput
                value={form.po_number}
                onChange={(e) => setForm((p) => ({ ...p, po_number: e.target.value }))}
                placeholder="PO-2026-0912"
                required
              />
            </FormField>

            <FormField label="DO / Delivery Note Number" required>
              <TextInput
                value={form.do_number}
                onChange={(e) => setForm((p) => ({ ...p, do_number: e.target.value }))}
                placeholder="DO-PTM-2026-004"
                required
              />
            </FormField>

            <FormField label="Batch / COA Number">
              <TextInput
                value={form.batch_number}
                onChange={(e) => setForm((p) => ({ ...p, batch_number: e.target.value }))}
                placeholder="BCH-15W40-01"
              />
            </FormField>

            <FormField label="Package Count (Drum / Pail / Tanker)" required>
              <NumberInput
                value={form.package_count}
                onChange={(str) => setForm((p) => ({ ...p, package_count: str }))}
                min={1}
                suffix="Unit"
              />
            </FormField>

            <FormField label={`Total Quantity Received (${selectedProduct?.uom || 'LITER'})`} required>
              <NumberInput
                value={form.quantity}
                onChange={(str) => setForm((p) => ({ ...p, quantity: str }))}
                allowDecimal
                min={0}
                suffix={selectedProduct?.uom || 'L'}
              />
            </FormField>

            <FormField label="Unit Price (IDR)">
              <NumberInput
                value={form.unit_price}
                onChange={(str) => setForm((p) => ({ ...p, unit_price: str }))}
                prefix="Rp"
              />
            </FormField>

            <div className="md:col-span-2 lg:col-span-3 bg-sky-tint p-3.5 flex flex-wrap items-center justify-between gap-2">
              <Text as="span" size="sm" weight="bold" tone="brand">
                Estimated Total Receipt Value
              </Text>
              <Heading as="div" size="lg" tone="primary">
                {formatCurrency(estTotal)}
              </Heading>
            </div>

            <div className="md:col-span-2 lg:col-span-3">
              <FormField label="Receiving Notes">
                <Textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Seal condition, visual inspection / COA check, delivery truck plate number..."
                />
              </FormField>
            </div>

            <div className="md:col-span-2 lg:col-span-3 flex justify-end gap-2">
              <Button type="button" variant="white" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={submitting}>
                {submitting ? 'Saving...' : 'Save & Post Stock'}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Table */}
      <DataTable
        title={`Warehouse Receiving History (${total})`}
        columns={columns}
        data={items}
        loading={loading}
        emptyText="No goods receipt records found."
        footer={
          <Pagination
            page={page}
            totalPages={totalPages}
            total={total}
            pageSize={pageSize}
            onPageChange={setPage}
          />
        }
      />
    </div>
  );
}
