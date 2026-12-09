import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Ban, Droplets, Gauge, Plus, X } from 'lucide-react';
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
  COMPARTMENT_OPTIONS,
  SERVICE_TYPE_OPTIONS,
  SHIFT_OPTIONS,
  STORAGE_TYPE_LABELS,
  formatCurrency,
  formatMeter,
  formatQty,
  formatTime,
  getStatusBadgeVariant,
  nowTimeISO,
  todayISO,
} from '../utils/format';

export function IssuesPage({ initialSearch = '', searchNonce = 0, onOpenFlowmeterSwap }) {
  const { user, hasPermission } = useAuth();
  const confirm = useConfirm();
  const toast = useToast();
  const canCreate = hasPermission('issue:create');
  const canVoid = hasPermission('issue:void');
  const canRelocate = hasPermission('flowmeter:relocate');

  const [showForm, setShowForm] = useState(canCreate);
  const [search, setSearch] = useState(initialSearch);
  const [filterStorage, setFilterStorage] = useState('');
  const [filterCompartment, setFilterCompartment] = useState('');
  const [onlyGaps, setOnlyGaps] = useState(false);
  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    if (searchNonce > 0 && initialSearch) {
      setSearch(initialSearch);
    }
  }, [initialSearch, searchNonce]);

  const [storages, setStorages] = useState([]);
  const [flowmeters, setFlowmeters] = useState([]);
  const [equipments, setEquipments] = useState([]);

  const loadRefs = useCallback(() => {
    Promise.all([
      apiRequest('/masters/storages', { params: { page_size: 100 } }),
      apiRequest('/masters/flowmeters', { params: { active_only: true, page_size: 100 } }),
      apiRequest('/masters/equipments', { params: { page_size: 100 } }),
    ])
      .then(([st, fm, eq]) => {
        setStorages(st.items || []);
        setFlowmeters(fm.items || []);
        setEquipments(eq.items || []);
      })
      .catch((err) => toast.error(err.message || 'Failed to load flowmeters and equipment data.'));
  }, [toast]);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  const queryParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      storage_id: filterStorage || undefined,
      compartment: filterCompartment || undefined,
      only_gaps: onlyGaps ? true : undefined,
    }),
    [debouncedSearch, filterStorage, filterCompartment, onlyGaps]
  );

  const { items, total, page, pageSize, totalPages, setPage, loading, refetch } = usePaginatedQuery(
    '/issues',
    { params: queryParams, pageSize: 10 }
  );

  // Form State (Auto-select assigned storage of Operator Lube!)
  const [form, setForm] = useState({
    issue_date: todayISO(),
    issue_time: nowTimeISO(),
    shift: 'SHIFT_1',
    storage_id: user?.assigned_storage_id || '',
    flowmeter_id: '',
    equipment_id: '',
    compartment: 'ENGINE',
    service_type: 'TOP_UP',
    work_order_number: '',
    unit_hm: '0',
    unit_km: '0',
    flowmeter_start: '0',
    flowmeter_end: '0',
    receiver_name: '',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  // Default storage to user's assigned_storage_id or first Lube Truck / Station
  useEffect(() => {
    if (storages.length > 0 && !form.storage_id) {
      const preferred =
        storages.find((s) => s.id === user?.assigned_storage_id) ||
        storages.find((s) => s.storage_type === 'LUBE_TRUCK') ||
        storages.find((s) => s.storage_type === 'LUBE_STATION') ||
        storages[0];
      if (preferred) {
        setForm((p) => ({ ...p, storage_id: preferred.id }));
      }
    }
  }, [storages, user?.assigned_storage_id, form.storage_id]);

  // Filter flowmeters belonging to selected storage
  const availableFlowmeters = useMemo(
    () => flowmeters.filter((f) => f.storage_id === form.storage_id),
    [flowmeters, form.storage_id]
  );

  const selectedFlowmeter = flowmeters.find((f) => f.id === form.flowmeter_id);
  const selectedEquipment = equipments.find((e) => e.id === form.equipment_id);

  const handleStorageChange = (storageId) => {
    setForm((p) => ({
      ...p,
      storage_id: storageId,
      flowmeter_id: '',
      flowmeter_start: '0',
      flowmeter_end: '0',
    }));
  };

  const handleFlowmeterChange = (fmId) => {
    const fm = flowmeters.find((f) => f.id === fmId);
    const reading = fm ? String(Number(fm.current_reading)) : '0';
    setForm((p) => ({
      ...p,
      flowmeter_id: fmId,
      flowmeter_start: reading,
      flowmeter_end: reading,
      compartment:
        fm?.product_category === 'GREASE'
          ? 'GREASE_POINT'
          : fm?.product_category === 'HYDRAULIC_OIL'
            ? 'HYDRAULIC'
            : fm?.product_category === 'TRANSMISSION_OIL'
              ? 'TRANSMISSION'
              : fm?.product_category === 'FINAL_DRIVE_OIL'
                ? 'FINAL_DRIVE'
                : 'ENGINE',
    }));
  };

  const handleEquipmentChange = (eqId) => {
    const eq = equipments.find((e) => e.id === eqId);
    setForm((p) => ({
      ...p,
      equipment_id: eqId,
      unit_hm: eq ? String(Number(eq.last_hm)) : '0',
      unit_km: eq ? String(Number(eq.last_km)) : '0',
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
    if (!form.storage_id || !form.flowmeter_id || !form.equipment_id) {
      toast.warning('Please select a Storage, Flowmeter, and Equipment Unit first.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/issues', {
        method: 'POST',
        body: {
          issue_date: form.issue_date,
          issue_time: form.issue_time || nowTimeISO(),
          shift: form.shift,
          storage_id: form.storage_id,
          flowmeter_id: form.flowmeter_id,
          equipment_id: form.equipment_id,
          compartment: form.compartment,
          service_type: form.service_type,
          work_order_number: form.work_order_number || null,
          unit_hm: Number(form.unit_hm || 0),
          unit_km: Number(form.unit_km || 0),
          flowmeter_start: startNum,
          flowmeter_end: endNum,
          receiver_name: form.receiver_name || null,
          notes: form.notes || null,
        },
      });
      // Advance form flowmeter_start immediately to new reading & reload refs
      setForm((p) => ({
        ...p,
        issue_time: nowTimeISO(),
        flowmeter_start: String(endNum),
        flowmeter_end: String(endNum),
        work_order_number: '',
        receiver_name: '',
        notes: '',
      }));
      toast.success('Flowmeter issue posted successfully.');
      loadRefs();
      refetch();
    } catch (err) {
      toast.error(err.message || 'Failed to record flowmeter issue.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoid = async (row) => {
    const ok = await confirm({
      title: `Void Issue ${row.issue_number}?`,
      message: `${formatQty(row.quantity, row.uom)} of ${row.product_code} will be returned to ${row.storage_code}. If this was the latest transaction on flowmeter ${row.flowmeter_code}, the totalizer will roll back automatically.`,
      confirmLabel: 'Yes, Void Issue',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await apiRequest(`/issues/${row.id}/void`, {
        method: 'POST',
        body: { reason: 'Voided issue transaction via app' },
      });
      toast.success(`Issue ${row.issue_number} has been voided.`);
      loadRefs();
      refetch();
    } catch (err) {
      toast.error(err.message || 'Failed to void issue transaction.');
    }
  };

  const storageOpts = storages.map((s) => ({
    value: s.id,
    label: `${s.code} — ${s.name}`,
    description: STORAGE_TYPE_LABELS[s.storage_type] || s.storage_type,
  }));
  const flowmeterOpts = availableFlowmeters.map((f) => ({
    value: f.id,
    label: `${f.code} — ${f.product_code} (${f.product_name})`,
    description: `Totalizer: ${formatMeter(f.current_reading)} • Stock: ${formatQty(f.current_stock, f.uom)}`,
  }));
  const equipmentOpts = equipments.map((e) => ({
    value: e.id,
    label: `${e.unit_code} — ${e.brand_model}`,
    description: `${e.unit_type} • Last HM: ${e.last_hm}`,
  }));

  const columns = [
    {
      key: 'issue_number',
      label: 'Issue No. / Date & Time',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.issue_number}</div>
          <div className="text-[12px] text-ink-muted">
            {r.issue_date} {formatTime(r.issue_time)} &bull; {r.shift}
          </div>
        </div>
      ),
    },
    {
      key: 'equipment_code',
      label: 'Equipment & HM',
      render: (_, r) => (
        <div>
          <div className="font-bold text-brand">
            {r.equipment_code} <span className="text-ink-muted font-normal">({r.compartment})</span>
          </div>
          <div className="text-[12px] text-ink-muted">
            HM: {r.unit_hm} &bull; {r.service_type} {r.work_order_number ? `• ${r.work_order_number}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'flowmeter_code',
      label: 'Storage / Flowmeter',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">
            {r.storage_code} &bull; {r.flowmeter_code}
          </div>
          <div className="text-[12px] text-ink-muted">
            {r.product_code} — {r.product_name}
          </div>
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
      label: 'Issued Volume',
      render: (_, r) => (
        <div>
          <div className="font-bold text-brand">{formatQty(r.quantity, r.uom)}</div>
          <div className="text-[12px] text-ink-muted">{formatCurrency(r.total_cost)}</div>
        </div>
      ),
    },
    {
      key: 'operator_name',
      label: 'Lube Operator',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.operator_name}</div>
          <div className="text-[12px] text-ink-muted">Receiver: {r.receiver_name || '-'}</div>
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
            placeholder="Search Issue No., Unit (DT-101), WO..."
            className="w-full sm:w-[250px]"
          />
          <div className="w-full sm:w-[210px]">
            <SearchableSelect
              options={storageOpts}
              value={filterStorage}
              onChange={setFilterStorage}
              placeholder="All Storages"
            />
          </div>
          <div className="w-full sm:w-[180px]">
            <SearchableSelect
              options={COMPARTMENT_OPTIONS}
              value={filterCompartment}
              onChange={setFilterCompartment}
              placeholder="All Compartments"
            />
          </div>
          <Button
            variant={onlyGaps ? 'danger' : 'white'}
            size="sm"
            onClick={() => setOnlyGaps((v) => !v)}
            leftIcon={<Icon as={AlertTriangle} size={14} />}
          >
            {onlyGaps ? 'Filter: Meter Gaps' : 'Show Meter Gaps Only'}
          </Button>
        </div>

        {canCreate && (
          <Button
            variant={showForm ? 'white' : 'primary'}
            onClick={() => setShowForm((v) => !v)}
            leftIcon={<Icon as={showForm ? X : Plus} size="sm" />}
          >
            {showForm ? 'Close Form' : 'New Flowmeter Issue'}
          </Button>
        )}
      </Surface>

      {/* Operator Lube Flowmeter Issue Form */}
      {showForm && canCreate && (
        <Surface elevation="md" className="p-5 sm:p-6 flex flex-col gap-5 relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Icon as={Droplets} size="md" className="text-sky" />
              <div>
                <Heading as="h2" size="lg">
                  Record Lubricant Issue (via Flowmeter)
                </Heading>
                <Text size="sm" tone="muted">
                  Select a Storage and Flowmeter Nozzle — Starting Reading fills automatically from the last totalizer value.
                </Text>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {user?.assigned_storage_name && (
                <Badge variant="sky">Assigned Storage: {user.assigned_storage_name}</Badge>
              )}
              {canRelocate && onOpenFlowmeterSwap && (
                <Button variant="white" size="sm" onClick={onOpenFlowmeterSwap}>
                  Swap / Relocate Flowmeter
                </Button>
              )}
            </div>
          </div>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <FormField label="Issue Date" required>
              <DateInput
                value={form.issue_date}
                onChange={(e) => setForm((p) => ({ ...p, issue_date: e.target.value }))}
                required
              />
            </FormField>

            <FormField label="Issue Time" required>
              <TimeInput
                value={form.issue_time}
                onChange={(e) => setForm((p) => ({ ...p, issue_time: e.target.value }))}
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

            <FormField label="Source Storage (Lube Truck / Bay)" required>
              <SearchableSelect
                options={storageOpts}
                value={form.storage_id}
                onChange={handleStorageChange}
                placeholder="Select Source Storage"
              />
            </FormField>

            <div className="md:col-span-2 lg:col-span-3">
              <FormField
                label="Flowmeter / Dispenser Nozzle (Auto-Linked Product)"
                helper={
                  availableFlowmeters.length === 0
                    ? 'No active flowmeters found for this storage.'
                    : 'Choose the flowmeter line matching the lubricant dispensed to the unit.'
                }
                required
              >
                <SearchableSelect
                  options={flowmeterOpts}
                  value={form.flowmeter_id}
                  onChange={handleFlowmeterChange}
                  placeholder="Select Flowmeter / Hose Reel..."
                />
              </FormField>
            </div>

            {/* Live Flowmeter Reading & Auto-Calculation Panel */}
            {selectedFlowmeter && (
              <div className="md:col-span-2 lg:col-span-3 bg-sky-tint p-4 grid grid-cols-1 sm:grid-cols-4 gap-4 items-center">
                <div>
                  <Text as="div" size="sm" tone="muted">
                    Linked Product
                  </Text>
                  <Text as="div" size="md" weight="bold" tone="brand">
                    {selectedFlowmeter.product_code} — {selectedFlowmeter.product_name}
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">
                    Last System Totalizer
                  </Text>
                  <Text as="div" size="lg" weight="bold" tone="primary">
                    {formatMeter(selectedFlowmeter.current_reading)} {selectedFlowmeter.uom}
                  </Text>
                </div>
                <div>
                  <Text as="div" size="sm" tone="muted">
                    Available Stock at {selectedFlowmeter.storage_code}
                  </Text>
                  <Text
                    as="div"
                    size="lg"
                    weight="bold"
                    tone={isInsufficient ? 'danger' : 'primary'}
                  >
                    {formatQty(selectedFlowmeter.current_stock, selectedFlowmeter.uom)}
                  </Text>
                </div>
                <div className="bg-surface p-3 shadow-xs">
                  <Text as="div" size="sm" tone="muted">
                    Issued Volume (End - Start)
                  </Text>
                  <Heading as="div" size="lg" tone={isInsufficient ? 'danger' : 'brand'}>
                    {formatQty(calcQty, selectedFlowmeter.uom)}
                  </Heading>
                </div>
              </div>
            )}

            <FormField label="Flowmeter Start (Auto-Filled)" required>
              <NumberInput
                value={form.flowmeter_start}
                onChange={(str) => setForm((p) => ({ ...p, flowmeter_start: str }))}
                allowDecimal
                min={0}
                suffix={selectedFlowmeter?.uom || 'L'}
              />
            </FormField>

            <FormField label="Flowmeter End (After Dispensing)" required>
              <NumberInput
                value={form.flowmeter_end}
                onChange={(str) => setForm((p) => ({ ...p, flowmeter_end: str }))}
                allowDecimal
                min={0}
                suffix={selectedFlowmeter?.uom || 'L'}
                error={endNum <= startNum && endNum > 0}
              />
            </FormField>

            <FormField label="Heavy Equipment Unit" required>
              <SearchableSelect
                options={equipmentOpts}
                value={form.equipment_id}
                onChange={handleEquipmentChange}
                placeholder="Select Unit (EX-201, DT-101...)"
              />
            </FormField>

            {/* Meter Gap Warning Banner */}
            {selectedFlowmeter && meterGap !== 0 && (
              <div className="md:col-span-2 lg:col-span-3 bg-danger-soft text-danger px-4 py-2.5 text-[12px] font-bold flex items-center gap-2">
                <Icon as={Gauge} size="sm" />
                {meterGap < 0
                  ? `Starting reading (${formatMeter(startNum)}) is lower than the last reading (${formatMeter(expectedStart)}). This will be rejected unless the meter is calibrated first.`
                  : `Meter gap of +${formatMeter(meterGap)} ${selectedFlowmeter.uom} detected from last reading (${formatMeter(expectedStart)}). Please explain the reason in the Notes field.`}
              </div>
            )}

            <FormField label="Unit Compartment" required>
              <SearchableSelect
                options={COMPARTMENT_OPTIONS}
                value={form.compartment}
                onChange={(val) => setForm((p) => ({ ...p, compartment: val || 'ENGINE' }))}
                placeholder="Select Compartment"
              />
            </FormField>

            <FormField label="Service Type" required>
              <SearchableSelect
                options={SERVICE_TYPE_OPTIONS}
                value={form.service_type}
                onChange={(val) => setForm((p) => ({ ...p, service_type: val || 'TOP_UP' }))}
                placeholder="Select Service Type"
              />
            </FormField>

            <FormField label="Work Order Number (WO)">
              <TextInput
                value={form.work_order_number}
                onChange={(e) => setForm((p) => ({ ...p, work_order_number: e.target.value }))}
                placeholder="WO-PS-250-01"
              />
            </FormField>

            <FormField
              label="Unit Hour Meter (HM)"
              helper={selectedEquipment ? `Last recorded HM: ${selectedEquipment.last_hm}` : undefined}
              required
            >
              <NumberInput
                value={form.unit_hm}
                onChange={(str) => setForm((p) => ({ ...p, unit_hm: str }))}
                allowDecimal
                min={0}
                suffix="HM"
              />
            </FormField>

            <FormField label="Unit Odometer (KM)">
              <NumberInput
                value={form.unit_km}
                onChange={(str) => setForm((p) => ({ ...p, unit_km: str }))}
                allowDecimal
                min={0}
                suffix="KM"
              />
            </FormField>

            <FormField label="Receiver / Mechanic Name">
              <TextInput
                value={form.receiver_name}
                onChange={(e) => setForm((p) => ({ ...p, receiver_name: e.target.value }))}
                placeholder="Mechanic or Equipment Operator name"
              />
            </FormField>

            <div className="md:col-span-2 lg:col-span-3">
              <FormField
                label={meterGap > 0 ? 'Notes / Meter Gap Reason (REQUIRED)' : 'Field Notes'}
                required={meterGap > 0}
              >
                <Textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Example: PS 250 HM, hydraulic hose leak top-up, or hose purging reason if a meter gap occurred..."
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
                  ? 'Posting...'
                  : `Post Issue (${formatQty(calcQty, selectedFlowmeter?.uom || '')})`}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Issues History Table */}
      <DataTable
        title={`Flowmeter Issue History (${total})`}
        columns={columns}
        data={items}
        loading={loading}
        emptyText="No flowmeter issue transactions found."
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
