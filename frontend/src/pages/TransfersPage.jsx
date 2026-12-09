import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, ArrowRight, Ban, Gauge, Plus, X } from 'lucide-react';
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
  SHIFT_OPTIONS,
  STORAGE_TYPE_LABELS,
  formatMeter,
  formatQty,
  formatTime,
  getStatusBadgeVariant,
  nowTimeISO,
  todayISO,
} from '../utils/format';

export function TransfersPage({ initialSearch = '', searchNonce = 0, onOpenFlowmeterSwap }) {
  const { hasPermission } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const canCreate = hasPermission('transfer:create');
  const canVoid = hasPermission('transfer:void');
  const canRelocate = hasPermission('flowmeter:relocate');

  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState(initialSearch);
  const [filterSource, setFilterSource] = useState('');
  const [filterDest, setFilterDest] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    if (searchNonce > 0 && initialSearch) {
      setSearch(initialSearch);
    }
  }, [initialSearch, searchNonce]);

  const [storages, setStorages] = useState([]);
  const [flowmeters, setFlowmeters] = useState([]);

  const loadRefs = useCallback(() => {
    Promise.all([
      apiRequest('/masters/storages', { params: { page_size: 100 } }),
      apiRequest('/masters/flowmeters', { params: { active_only: true, page_size: 100 } }),
    ])
      .then(([st, fm]) => {
        setStorages(st.items || []);
        setFlowmeters(fm.items || []);
      })
      .catch((err) => toast.error(err.message || 'Failed to load storage and flowmeter data.'));
  }, [toast]);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  const queryParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      source_storage_id: filterSource || undefined,
      destination_storage_id: filterDest || undefined,
    }),
    [debouncedSearch, filterSource, filterDest]
  );

  const { items, total, page, pageSize, totalPages, setPage, loading, refetch } = usePaginatedQuery(
    '/transfers',
    { params: queryParams, pageSize: 10 }
  );

  const [form, setForm] = useState({
    transfer_date: todayISO(),
    transfer_time: nowTimeISO(),
    shift: 'SHIFT_1',
    source_storage_id: '',
    destination_storage_id: '',
    source_flowmeter_id: '',
    flowmeter_start: '0',
    flowmeter_end: '0',
    received_by_name: '',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  // Default source storage to Main Warehouse
  useEffect(() => {
    if (storages.length > 0 && !form.source_storage_id) {
      const mainWh = storages.find((s) => s.storage_type === 'MAIN_WAREHOUSE') || storages[0];
      setForm((p) => ({ ...p, source_storage_id: mainWh.id }));
    }
  }, [storages, form.source_storage_id]);

  const sourceFlowmeters = useMemo(
    () => flowmeters.filter((f) => f.storage_id === form.source_storage_id),
    [flowmeters, form.source_storage_id]
  );

  const selectedFlowmeter = flowmeters.find((f) => f.id === form.source_flowmeter_id);

  const handleSourceStorageChange = (srcId) => {
    setForm((p) => ({
      ...p,
      source_storage_id: srcId,
      destination_storage_id: p.destination_storage_id === srcId ? '' : p.destination_storage_id,
      source_flowmeter_id: '',
      flowmeter_start: '0',
      flowmeter_end: '0',
    }));
  };

  const handleFlowmeterChange = (fmId) => {
    const fm = flowmeters.find((f) => f.id === fmId);
    const reading = fm ? String(Number(fm.current_reading)) : '0';
    setForm((p) => ({
      ...p,
      source_flowmeter_id: fmId,
      flowmeter_start: reading,
      flowmeter_end: reading,
    }));
  };

  const startNum = Number(form.flowmeter_start || 0);
  const endNum = Number(form.flowmeter_end || 0);
  const expectedStart = selectedFlowmeter ? Number(selectedFlowmeter.current_reading) : 0;
  const availableStock = selectedFlowmeter ? Number(selectedFlowmeter.current_stock) : 0;
  const calcQty = Math.max(0, Number((endNum - startNum).toFixed(2)));
  const meterGap = selectedFlowmeter ? Number((startNum - expectedStart).toFixed(2)) : 0;
  const isInsufficient = selectedFlowmeter && calcQty > availableStock;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.source_storage_id || !form.destination_storage_id || !form.source_flowmeter_id) {
      toast.warning('Please select a Source Storage, Source Flowmeter, and Destination Storage.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/transfers', {
        method: 'POST',
        body: {
          transfer_date: form.transfer_date,
          transfer_time: form.transfer_time || nowTimeISO(),
          shift: form.shift,
          source_storage_id: form.source_storage_id,
          destination_storage_id: form.destination_storage_id,
          source_flowmeter_id: form.source_flowmeter_id,
          flowmeter_start: startNum,
          flowmeter_end: endNum,
          received_by_name: form.received_by_name || null,
          notes: form.notes || null,
        },
      });
      setForm((p) => ({
        ...p,
        transfer_time: nowTimeISO(),
        flowmeter_start: String(endNum),
        flowmeter_end: String(endNum),
        received_by_name: '',
        notes: '',
      }));
      toast.success('Inter-storage transfer posted successfully.');
      loadRefs();
      refetch();
    } catch (err) {
      toast.error(err.message || 'Failed to record storage transfer.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoid = async (row) => {
    const ok = await confirm({
      title: `Void Transfer ${row.transfer_number}?`,
      message: `${formatQty(row.quantity, row.uom)} of ${row.product_code} will be moved back from ${row.destination_storage_code} to ${row.source_storage_code}.`,
      confirmLabel: 'Yes, Void Transfer',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/transfers/${row.id}/void`, {
        method: 'POST',
        body: { reason: 'Voided inter-storage transfer via app' },
      });
      toast.success(`Transfer ${row.transfer_number} has been voided.`);
      loadRefs();
      refetch();
    } catch (err) {
      toast.error(err.message || 'Failed to void transfer.');
    }
  };

  const storageOpts = storages.map((s) => ({
    value: s.id,
    label: `${s.code} — ${s.name}`,
    description: STORAGE_TYPE_LABELS[s.storage_type] || s.storage_type,
  }));
  const destStorageOpts = storageOpts.filter((s) => s.value !== form.source_storage_id);
  const flowmeterOpts = sourceFlowmeters.map((f) => ({
    value: f.id,
    label: `${f.code} — ${f.product_code} (${f.product_name})`,
    description: `Totalizer: ${formatMeter(f.current_reading)} • Stock: ${formatQty(f.current_stock, f.uom)}`,
  }));

  const columns = [
    {
      key: 'transfer_number',
      label: 'Transfer No. / Date & Time',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.transfer_number}</div>
          <div className="text-[12px] text-ink-muted">
            {r.transfer_date} {formatTime(r.transfer_time)} &bull; {r.shift}
          </div>
        </div>
      ),
    },
    {
      key: 'route',
      label: 'Route (Source -> Destination)',
      render: (_, r) => (
        <div className="flex items-center gap-1.5">
          <Badge variant="blue">{r.source_storage_code}</Badge>
          <Icon as={ArrowRight} size={13} className="text-ink-muted" />
          <Badge variant="sky">{r.destination_storage_code}</Badge>
        </div>
      ),
    },
    {
      key: 'product_code',
      label: 'Product & Source Flowmeter',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">
            {r.product_code} — {r.product_name}
          </div>
          <div className="text-[12px] text-ink-muted">Meter: {r.source_flowmeter_code}</div>
        </div>
      ),
    },
    {
      key: 'flowmeter_reading',
      label: 'Flowmeter Reading',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">
            {formatMeter(r.flowmeter_start)} -&gt; {formatMeter(r.flowmeter_end)}
          </div>
          {Number(r.meter_gap) > 0 ? (
            <Badge variant="danger">Gap +{formatMeter(r.meter_gap)}</Badge>
          ) : (
            <span className="text-[12px] text-ink-muted">Continuous (0 Gap)</span>
          )}
        </div>
      ),
    },
    {
      key: 'quantity',
      label: 'Transfer Volume',
      render: (_, r) => <span className="font-bold text-brand">{formatQty(r.quantity, r.uom)}</span>,
    },
    {
      key: 'operator_name',
      label: 'Operator / Receiver',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.operator_name}</div>
          <div className="text-[12px] text-ink-muted">Receiver: {r.received_by_name || '-'}</div>
        </div>
      ),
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
          <span className="text-[12px] text-ink-muted">-</span>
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
            placeholder="Search Transfer No., receiver, notes..."
            className="w-full sm:w-[250px]"
          />
          <div className="w-full sm:w-[210px]">
            <SearchableSelect
              options={storageOpts}
              value={filterSource}
              onChange={setFilterSource}
              placeholder="Source Storage"
            />
          </div>
          <div className="w-full sm:w-[210px]">
            <SearchableSelect
              options={storageOpts}
              value={filterDest}
              onChange={setFilterDest}
              placeholder="Destination Storage"
            />
          </div>
        </div>

        {canCreate && (
          <Button
            variant={showForm ? 'white' : 'primary'}
            onClick={() => setShowForm((v) => !v)}
            leftIcon={<Icon as={showForm ? X : Plus} size="sm" />}
          >
            {showForm ? 'Close Form' : 'New Flowmeter Transfer'}
          </Button>
        )}
      </Surface>

      {/* Transfer Form */}
      {showForm && canCreate && (
        <Surface elevation="md" className="p-5 sm:p-6 flex flex-col gap-5 relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Icon as={ArrowLeftRight} size="md" className="text-brand" />
              <div>
                <Heading as="h2" size="lg">
                  Inter-Storage Transfer via Flowmeter
                </Heading>
                <Text size="sm" tone="muted">
                  Example: Main Warehouse (WH-MAIN) -&gt; Lube Station (LB-WS01) or Mobile Lube Truck (LT-01 / LT-02).
                </Text>
              </div>
            </div>
            {canRelocate && onOpenFlowmeterSwap && (
              <Button variant="white" size="sm" onClick={onOpenFlowmeterSwap}>
                Swap / Relocate Flowmeter
              </Button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <FormField label="Transfer Date" required>
              <DateInput
                value={form.transfer_date}
                onChange={(e) => setForm((p) => ({ ...p, transfer_date: e.target.value }))}
                required
              />
            </FormField>

            <FormField label="Transfer Time" required>
              <TimeInput
                value={form.transfer_time}
                onChange={(e) => setForm((p) => ({ ...p, transfer_time: e.target.value }))}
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

            <FormField label="Source Storage" required>
              <SearchableSelect
                options={storageOpts}
                value={form.source_storage_id}
                onChange={handleSourceStorageChange}
                placeholder="Select Source Storage"
              />
            </FormField>

            <div className="md:col-span-2">
              <FormField label="Source Pump Flowmeter" required>
                <SearchableSelect
                  options={flowmeterOpts}
                  value={form.source_flowmeter_id}
                  onChange={handleFlowmeterChange}
                  placeholder="Select Source Pump Flowmeter..."
                />
              </FormField>
            </div>

            <FormField label="Destination Storage" required>
              <SearchableSelect
                options={destStorageOpts}
                value={form.destination_storage_id}
                onChange={(val) => setForm((p) => ({ ...p, destination_storage_id: val }))}
                placeholder="Select Target Lube Bay / Lube Truck"
              />
            </FormField>

            {selectedFlowmeter && (
              <div className="md:col-span-2 lg:col-span-3 bg-sky-tint p-4 grid grid-cols-1 sm:grid-cols-4 gap-4 items-center">
                <div>
                  <Text as="div" size="sm" tone="muted">
                    Transferred Product
                  </Text>
                  <Text as="div" size="md" weight="bold" tone="brand">
                    {selectedFlowmeter.product_code} — {selectedFlowmeter.product_name}
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">
                    Last Pump Totalizer
                  </Text>
                  <Text as="div" size="lg" weight="bold" tone="primary">
                    {formatMeter(selectedFlowmeter.current_reading)} {selectedFlowmeter.uom}
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">
                    Source Stock ({selectedFlowmeter.storage_code})
                  </Text>
                  <Text as="div" size="lg" weight="bold" tone={isInsufficient ? 'danger' : 'primary'}>
                    {formatQty(selectedFlowmeter.current_stock, selectedFlowmeter.uom)}
                  </Text>
                </div>
                <div className="bg-surface p-3 shadow-xs">
                  <Text as="div" size="sm" tone="muted">
                    Transfer Volume
                  </Text>
                  <Heading as="div" size="lg" tone={isInsufficient ? 'danger' : 'brand'}>
                    {formatQty(calcQty, selectedFlowmeter.uom)}
                  </Heading>
                </div>
              </div>
            )}

            <FormField label="Flowmeter Start" required>
              <NumberInput
                value={form.flowmeter_start}
                onChange={(str) => setForm((p) => ({ ...p, flowmeter_start: str }))}
                allowDecimal
                min={0}
                suffix={selectedFlowmeter?.uom || 'L'}
              />
            </FormField>

            <FormField label="Flowmeter End" required>
              <NumberInput
                value={form.flowmeter_end}
                onChange={(str) => setForm((p) => ({ ...p, flowmeter_end: str }))}
                allowDecimal
                min={0}
                suffix={selectedFlowmeter?.uom || 'L'}
              />
            </FormField>

            <FormField label="Received By (Operator / Truck Driver)">
              <TextInput
                value={form.received_by_name}
                onChange={(e) => setForm((p) => ({ ...p, received_by_name: e.target.value }))}
                placeholder="Receiver name at destination storage"
              />
            </FormField>

            {selectedFlowmeter && meterGap !== 0 && (
              <div className="md:col-span-2 lg:col-span-3 bg-danger-soft text-danger px-4 py-2.5 text-[12px] font-bold flex items-center gap-2">
                <Icon as={Gauge} size="sm" />
                {meterGap < 0
                  ? `Starting reading (${formatMeter(startNum)}) is lower than the last reading (${formatMeter(expectedStart)})!`
                  : `Meter gap of +${formatMeter(meterGap)} ${selectedFlowmeter.uom} detected. Please explain the reason in the Notes field.`}
              </div>
            )}

            <div className="md:col-span-2 lg:col-span-3">
              <FormField label={meterGap > 0 ? 'Notes / Meter Gap Reason (REQUIRED)' : 'Transfer Notes'}>
                <Textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Example: Daily tank refill for LT-01 before pit dispatch..."
                />
              </FormField>
            </div>

            <div className="md:col-span-2 lg:col-span-3 flex justify-end gap-2">
              <Button type="button" variant="white" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submitting || !selectedFlowmeter || calcQty <= 0 || isInsufficient}
              >
                {submitting
                  ? 'Posting Transfer...'
                  : `Post Transfer (${formatQty(calcQty, selectedFlowmeter?.uom || '')})`}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Transfers History Table */}
      <DataTable
        title={`Inter-Storage Transfer History (${total})`}
        columns={columns}
        data={items}
        loading={loading}
        emptyText="No inter-storage transfer records found."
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
