import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  ClipboardList,
  Gauge,
  MoveRight,
  Package,
  Sliders,
  X,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Badge,
  Button,
  Checkbox,
  DateInput,
  Heading,
  Icon,
  NumberInput,
  Surface,
  Text,
  TextInput,
  TimeInput,
} from '../components/atoms';
import { FormField, Pagination, SearchInput, SearchableSelect } from '../components/molecules';
import { DataTable } from '../components/organisms';
import { useAuth } from '../context/AuthContext';
import { useDebounce } from '../hooks/useDebounce';
import { usePaginatedQuery } from '../hooks/usePaginatedQuery';
import { usePersistedState } from '../hooks/usePersistedState';
import {
  STORAGE_TYPE_LABELS,
  formatCurrency,
  formatMeter,
  formatQty,
  formatTime,
  getStatusBadgeVariant,
  nowTimeISO,
  todayISO,
} from '../utils/format';

export function InventoryPage({ initialSearch = '', searchNonce = 0, initialSubTab = '' }) {
  const { hasPermission } = useAuth();
  const canAdjust = hasPermission('inventory:adjust');
  const canRelocate = hasPermission('flowmeter:relocate');

  const [subTab, setSubTab] = usePersistedState('inventory_subtab', 'stocks');
  const [search, setSearch] = useState(initialSearch);
  const [filterStorage, setFilterStorage] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [filterMvType, setFilterMvType] = useState('');
  const [notice, setNotice] = useState('');
  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    if (searchNonce > 0) {
      if (initialSubTab) {
        setSubTab(initialSubTab);
      }
      if (initialSearch) {
        setSearch(initialSearch);
        if (initialSearch.toUpperCase().startsWith('FM-')) {
          setSubTab('flowmeters');
        }
      }
    }
  }, [initialSearch, initialSubTab, searchNonce, setSubTab]);

  const [storages, setStorages] = useState([]);
  const [products, setProducts] = useState([]);
  const [allFlowmeters, setAllFlowmeters] = useState([]);

  const loadRefs = () => {
    Promise.all([
      apiRequest('/masters/storages', { params: { page_size: 100 } }),
      apiRequest('/masters/products', { params: { page_size: 100 } }),
      apiRequest('/masters/flowmeters', { params: { active_only: true, page_size: 100 } }),
    ])
      .then(([st, pr, fm]) => {
        setStorages(st.items || []);
        setProducts(pr.items || []);
        setAllFlowmeters(fm.items || []);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadRefs();
  }, []);

  // 1. Stocks Query
  const stockParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      storage_id: filterStorage || undefined,
      low_stock_only: lowOnly ? true : undefined,
    }),
    [debouncedSearch, filterStorage, lowOnly]
  );
  const stocksQ = usePaginatedQuery('/inventory/stocks', {
    params: stockParams,
    pageSize: 12,
    enabled: subTab === 'stocks',
  });

  // 2. Flowmeters Query & History Query
  const fmParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      storage_id: filterStorage || undefined,
    }),
    [debouncedSearch, filterStorage]
  );
  const flowmetersQ = usePaginatedQuery('/masters/flowmeters', {
    params: fmParams,
    pageSize: 12,
    enabled: subTab === 'flowmeters',
  });

  const fmHistoryParams = useMemo(
    () => ({
      storage_id: filterStorage || undefined,
      search: debouncedSearch || undefined,
    }),
    [filterStorage, debouncedSearch]
  );
  const fmHistoryQ = usePaginatedQuery('/masters/flowmeters/history', {
    params: fmHistoryParams,
    pageSize: 8,
    enabled: subTab === 'flowmeters',
  });

  // 3. Stock Movements (Ledger) Query
  const mvParams = useMemo(
    () => ({
      search: debouncedSearch || undefined,
      storage_id: filterStorage || undefined,
      movement_type: filterMvType || undefined,
    }),
    [debouncedSearch, filterStorage, filterMvType]
  );
  const movementsQ = usePaginatedQuery('/inventory/movements', {
    params: mvParams,
    pageSize: 15,
    enabled: subTab === 'ledger',
  });

  // Stock Count Adjustment Panel
  const [showAdjust, setShowAdjust] = useState(false);
  const [adjForm, setAdjForm] = useState({
    adjustment_date: todayISO(),
    adjustment_time: nowTimeISO(),
    storage_id: '',
    product_id: '',
    actual_quantity: '0',
    notes: '',
  });
  const [adjError, setAdjError] = useState('');
  const [adjBusy, setAdjBusy] = useState(false);

  const handleAdjustSubmit = async (e) => {
    e.preventDefault();
    setAdjError('');
    setAdjBusy(true);
    try {
      await apiRequest('/inventory/adjust', {
        method: 'POST',
        body: {
          adjustment_date: adjForm.adjustment_date,
          adjustment_time: adjForm.adjustment_time || nowTimeISO(),
          storage_id: adjForm.storage_id,
          product_id: adjForm.product_id,
          actual_quantity: Number(adjForm.actual_quantity || 0),
          notes: adjForm.notes,
        },
      });
      setShowAdjust(false);
      setAdjForm((p) => ({ ...p, adjustment_time: nowTimeISO(), notes: '' }));
      setNotice('Stock count adjustment saved successfully.');
      stocksQ.refetch();
    } catch (err) {
      setAdjError(err.message);
    } finally {
      setAdjBusy(false);
    }
  };

  // Flowmeter Calibration Panel
  const [calTarget, setCalTarget] = useState(null);
  const [calForm, setCalForm] = useState({
    new_reading: '0',
    calibration_date: todayISO(),
    calibration_time: nowTimeISO(),
    notes: '',
  });
  const [calError, setCalError] = useState('');
  const [calBusy, setCalBusy] = useState(false);

  const openCalibrate = (fm) => {
    setRelocateTarget(null);
    setShowSwap(false);
    setCalTarget(fm);
    setCalForm({
      new_reading: String(Number(fm.current_reading)),
      calibration_date: todayISO(),
      calibration_time: nowTimeISO(),
      notes: 'Routine meter calibration / reset',
    });
    setCalError('');
  };

  const handleCalibrateSubmit = async (e) => {
    e.preventDefault();
    if (!calTarget) return;
    setCalError('');
    setCalBusy(true);
    try {
      await apiRequest(`/masters/flowmeters/${calTarget.id}/calibrate`, {
        method: 'POST',
        body: {
          new_reading: Number(calForm.new_reading || 0),
          calibration_date: calForm.calibration_date,
          calibration_time: calForm.calibration_time || nowTimeISO(),
          notes: calForm.notes,
        },
      });
      setNotice(`Calibration for flowmeter ${calTarget.code} saved successfully.`);
      setCalTarget(null);
      loadRefs();
      flowmetersQ.refetch();
      fmHistoryQ.refetch();
    } catch (err) {
      setCalError(err.message);
    } finally {
      setCalBusy(false);
    }
  };

  // Flowmeter Relocate (Move single flowmeter to another storage)
  const [relocateTarget, setRelocateTarget] = useState(null);
  const [relForm, setRelForm] = useState({
    target_storage_id: '',
    target_product_id: '',
    effective_date: todayISO(),
    effective_time: nowTimeISO(),
    new_reading: '0',
    reason: '',
  });
  const [relError, setRelError] = useState('');
  const [relBusy, setRelBusy] = useState(false);

  const openRelocate = (fm) => {
    setCalTarget(null);
    setShowSwap(false);
    setRelocateTarget(fm);
    setRelForm({
      target_storage_id: '',
      target_product_id: fm.product_id,
      effective_date: todayISO(),
      effective_time: nowTimeISO(),
      new_reading: String(Number(fm.current_reading)),
      reason: '',
    });
    setRelError('');
  };

  const handleRelocateSubmit = async (e) => {
    e.preventDefault();
    if (!relocateTarget) return;
    setRelError('');
    if (!relForm.target_storage_id) {
      setRelError('Please select a target storage for the flowmeter.');
      return;
    }
    setRelBusy(true);
    try {
      const res = await apiRequest(`/masters/flowmeters/${relocateTarget.id}/relocate`, {
        method: 'POST',
        body: {
          target_storage_id: relForm.target_storage_id,
          target_product_id: relForm.target_product_id || null,
          effective_date: relForm.effective_date,
          effective_time: relForm.effective_time || nowTimeISO(),
          new_reading: Number(relForm.new_reading || 0),
          reason: relForm.reason,
        },
      });
      setNotice(
        `Flowmeter ${res.code} relocated to ${res.storage_code} (${res.storage_name}).`
      );
      setRelocateTarget(null);
      loadRefs();
      flowmetersQ.refetch();
      fmHistoryQ.refetch();
    } catch (err) {
      setRelError(err.message);
    } finally {
      setRelBusy(false);
    }
  };

  // Flowmeter SWAP (Atomic exchange of 2 flowmeters between 2 storages)
  const [showSwap, setShowSwap] = useState(false);
  const [swapForm, setSwapForm] = useState({
    flowmeter_a_id: '',
    flowmeter_b_id: '',
    swap_products: false,
    effective_date: todayISO(),
    effective_time: nowTimeISO(),
    reading_a: '',
    reading_b: '',
    reason: '',
  });
  const [swapError, setSwapError] = useState('');
  const [swapBusy, setSwapBusy] = useState(false);

  const selectedFmA = allFlowmeters.find((f) => f.id === swapForm.flowmeter_a_id);
  const selectedFmB = allFlowmeters.find((f) => f.id === swapForm.flowmeter_b_id);

  const handleSelectFmA = (id) => {
    const fm = allFlowmeters.find((f) => f.id === id);
    setSwapForm((p) => ({
      ...p,
      flowmeter_a_id: id,
      flowmeter_b_id:
        selectedFmB && fm && selectedFmB.storage_id === fm.storage_id ? '' : p.flowmeter_b_id,
      reading_a: fm ? String(Number(fm.current_reading)) : '',
    }));
  };

  const handleSelectFmB = (id) => {
    const fm = allFlowmeters.find((f) => f.id === id);
    setSwapForm((p) => ({
      ...p,
      flowmeter_b_id: id,
      reading_b: fm ? String(Number(fm.current_reading)) : '',
    }));
  };

  const handleSwapSubmit = async (e) => {
    e.preventDefault();
    setSwapError('');
    if (!swapForm.flowmeter_a_id || !swapForm.flowmeter_b_id) {
      setSwapError('Please select Flowmeter A and Flowmeter B from two different storages.');
      return;
    }
    setSwapBusy(true);
    try {
      const res = await apiRequest('/masters/flowmeters/swap', {
        method: 'POST',
        body: {
          flowmeter_a_id: swapForm.flowmeter_a_id,
          flowmeter_b_id: swapForm.flowmeter_b_id,
          swap_products: swapForm.swap_products,
          effective_date: swapForm.effective_date,
          effective_time: swapForm.effective_time || nowTimeISO(),
          reading_a: swapForm.reading_a !== '' ? Number(swapForm.reading_a) : null,
          reading_b: swapForm.reading_b !== '' ? Number(swapForm.reading_b) : null,
          reason: swapForm.reason,
        },
      });
      setNotice(res.message || 'Flowmeters swapped between storages successfully.');
      setShowSwap(false);
      setSwapForm({
        flowmeter_a_id: '',
        flowmeter_b_id: '',
        swap_products: false,
        effective_date: todayISO(),
        effective_time: nowTimeISO(),
        reading_a: '',
        reading_b: '',
        reason: '',
      });
      loadRefs();
      flowmetersQ.refetch();
      fmHistoryQ.refetch();
    } catch (err) {
      setSwapError(err.message);
    } finally {
      setSwapBusy(false);
    }
  };

  const storageOpts = storages.map((s) => ({
    value: s.id,
    label: `${s.code} — ${s.name}`,
    description: STORAGE_TYPE_LABELS[s.storage_type] || s.storage_type,
  }));
  const productOpts = products.map((p) => ({
    value: p.id,
    label: `${p.code} — ${p.name}`,
    description: p.uom,
  }));
  const fmAOpts = allFlowmeters.map((f) => ({
    value: f.id,
    label: `${f.code} (${f.storage_code}) — ${f.product_code}`,
    description: `Totalizer: ${formatMeter(f.current_reading)} ${f.uom}`,
  }));
  const fmBOpts = allFlowmeters
    .filter((f) => !selectedFmA || f.storage_id !== selectedFmA.storage_id)
    .map((f) => ({
      value: f.id,
      label: `${f.code} (${f.storage_code}) — ${f.product_code}`,
      description: `Totalizer: ${formatMeter(f.current_reading)} ${f.uom}`,
    }));

  const stockColumns = [
    {
      key: 'storage_code',
      label: 'Storage / Location',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">
            {r.storage_code} — {r.storage_name}
          </div>
          <div className="text-[12px] text-ink-muted">
            {STORAGE_TYPE_LABELS[r.storage_type] || r.storage_type} &bull; {r.site_name}
          </div>
        </div>
      ),
    },
    {
      key: 'product_code',
      label: 'Oil & Grease Product',
      render: (_, r) => (
        <div>
          <div className="font-bold text-brand">{r.product_code}</div>
          <div className="text-[12px] text-ink-muted">
            {r.product_name} ({r.viscosity_grade})
          </div>
        </div>
      ),
    },
    {
      key: 'quantity',
      label: 'Live Balance',
      render: (_, r) => (
        <span className={`font-bold ${r.is_low_stock ? 'text-danger' : 'text-ink'}`}>
          {formatQty(r.quantity, r.uom)}
        </span>
      ),
    },
    {
      key: 'min_stock_level',
      label: 'Min. Stock',
      render: (_, r) => <span>{formatQty(r.min_stock_level, r.uom)}</span>,
    },
    {
      key: 'stock_value',
      label: 'Inventory Value',
      render: (val) => <span className="font-bold">{formatCurrency(val)}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (_, r) =>
        r.is_low_stock ? (
          <Badge variant="danger">LOW STOCK</Badge>
        ) : (
          <Badge variant="blue">OK</Badge>
        ),
    },
  ];

  const fmColumns = [
    {
      key: 'code',
      label: 'Flowmeter Code / SN',
      render: (_, r) => (
        <div>
          <div className="font-bold text-brand">{r.code}</div>
          <div className="text-[12px] text-ink-muted">
            {r.name} {r.serial_number ? `• SN ${r.serial_number}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'storage_code',
      label: 'Current Storage',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.storage_code}</div>
          <div className="text-[12px] text-ink-muted">{r.storage_name}</div>
        </div>
      ),
    },
    {
      key: 'product_code',
      label: 'Assigned Product',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.product_code}</div>
          <div className="text-[12px] text-ink-muted">{r.product_name}</div>
        </div>
      ),
    },
    {
      key: 'current_reading',
      label: 'Current Totalizer',
      render: (_, r) => (
        <span className="font-bold text-brand">
          {formatMeter(r.current_reading)} {r.uom}
        </span>
      ),
    },
    {
      key: 'current_stock',
      label: 'Linked Tank Stock',
      render: (_, r) => <span className="font-bold">{formatQty(r.current_stock, r.uom)}</span>,
    },
    {
      key: 'last_calibrated_at',
      label: 'Last Calibrated',
      render: (val) => <span>{val || '-'}</span>,
    },
    {
      key: 'actions',
      label: 'Field Actions',
      render: (_, r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          {canRelocate && (
            <Button
              variant="white"
              size="sm"
              onClick={() => openRelocate(r)}
              leftIcon={<Icon as={MoveRight} size={13} />}
            >
              Relocate
            </Button>
          )}
          {canAdjust && (
            <Button variant="white" size="sm" onClick={() => openCalibrate(r)}>
              Calibrate
            </Button>
          )}
          {!canRelocate && !canAdjust && (
            <Badge variant={r.is_active ? 'blue' : 'muted'}>{r.is_active ? 'Active' : 'Inactive'}</Badge>
          )}
        </div>
      ),
    },
  ];

  const fmHistoryColumns = [
    {
      key: 'event_date',
      label: 'Date & Time / Event',
      render: (_, r) => (
        <div>
          <Badge variant={getStatusBadgeVariant(r.event_type)}>{r.event_type}</Badge>
          <div className="text-[12px] text-ink-muted mt-1">
            {r.event_date} &bull; {formatTime(r.event_time)}
          </div>
        </div>
      ),
    },
    {
      key: 'flowmeter_code',
      label: 'Flowmeter',
      render: (_, r) => (
        <div>
          <div className="font-bold text-brand">{r.flowmeter_code}</div>
          {r.counterpart_flowmeter_code && (
            <div className="text-[12px] text-ink-muted">
              Swapped with: <strong>{r.counterpart_flowmeter_code}</strong>
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'storage_move',
      label: 'Storage Change',
      render: (_, r) => (
        <div className="flex items-center gap-1.5">
          <Badge variant="muted">{r.from_storage_code}</Badge>
          <Icon as={ArrowRight} size={13} className="text-ink-muted" />
          <Badge variant="sky">{r.to_storage_code}</Badge>
        </div>
      ),
    },
    {
      key: 'product_move',
      label: 'Product',
      render: (_, r) =>
        r.from_product_code === r.to_product_code ? (
          <span className="font-bold">{r.to_product_code}</span>
        ) : (
          <span>
            {r.from_product_code} -&gt; <strong>{r.to_product_code}</strong>
          </span>
        ),
    },
    {
      key: 'reading',
      label: 'Totalizer (Before -> After)',
      render: (_, r) => (
        <span>
          {formatMeter(r.reading_before)} -&gt; <strong>{formatMeter(r.reading_after)}</strong>
        </span>
      ),
    },
    {
      key: 'actor_name',
      label: 'Operator & Reason',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.actor_name}</div>
          <div className="text-[12px] text-ink-muted max-w-[260px] truncate">{r.reason}</div>
        </div>
      ),
    },
  ];

  const mvColumns = [
    {
      key: 'movement_date',
      label: 'Date & Time / Ref',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.reference_number}</div>
          <div className="text-[12px] text-ink-muted">
            {r.movement_date} &bull; {formatTime(r.movement_time)}
          </div>
        </div>
      ),
    },
    {
      key: 'movement_type',
      label: 'Movement Type',
      render: (val) => <Badge variant={getStatusBadgeVariant(val)}>{val}</Badge>,
    },
    {
      key: 'storage_code',
      label: 'Storage / Product',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">
            {r.storage_code} &bull; {r.product_code}
          </div>
          <div className="text-[12px] text-ink-muted">{r.product_name}</div>
        </div>
      ),
    },
    {
      key: 'flowmeter',
      label: 'Flowmeter',
      render: (_, r) =>
        r.flowmeter_code ? (
          <div>
            <div className="font-bold text-ink">{r.flowmeter_code}</div>
            <div className="text-[12px] text-ink-muted">
              {formatMeter(r.flowmeter_start)} -&gt; {formatMeter(r.flowmeter_end)}
            </div>
          </div>
        ) : (
          <span className="text-ink-muted">-</span>
        ),
    },
    {
      key: 'quantity_delta',
      label: 'Change (+/-)',
      render: (_, r) => {
        const num = Number(r.quantity_delta);
        return (
          <span className={`font-bold ${num >= 0 ? 'text-brand' : 'text-danger'}`}>
            {num >= 0 ? '+' : ''}
            {formatQty(num, r.uom)}
          </span>
        );
      },
    },
    {
      key: 'balance',
      label: 'Balance (Before -> After)',
      render: (_, r) => (
        <span className="text-[12px]">
          {formatQty(r.balance_before)} -&gt; <strong>{formatQty(r.balance_after, r.uom)}</strong>
        </span>
      ),
    },
    {
      key: 'actor_name',
      label: 'Operator & Notes',
      render: (_, r) => (
        <div>
          <div className="font-bold text-ink">{r.actor_name}</div>
          <div className="text-[12px] text-ink-muted max-w-[240px] truncate">{r.notes || '-'}</div>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'stocks', label: 'Storage Stock Balances', icon: Package },
          { key: 'flowmeters', label: 'Flowmeters, Swap & Calibration', icon: Gauge },
          { key: 'ledger', label: 'Stock Ledger', icon: ClipboardList },
        ].map((t) => (
          <Button
            key={t.key}
            variant={subTab === t.key ? 'primary' : 'white'}
            onClick={() => {
              setSubTab(t.key);
              setNotice('');
            }}
            leftIcon={<Icon as={t.icon} size="sm" />}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {notice && (
        <div className="bg-sky-tint text-brand px-4 py-2.5 text-[12px] font-bold flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} className="cursor-pointer font-bold">
            &times;
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <Surface elevation="sm" className="p-4 flex flex-wrap items-center justify-between gap-3 relative z-20">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-0">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search storage code, product, flowmeter, or ref..."
            className="w-full sm:w-[270px]"
          />
          <div className="w-full sm:w-[220px]">
            <SearchableSelect
              options={storageOpts}
              value={filterStorage}
              onChange={setFilterStorage}
              placeholder="All Storages"
            />
          </div>
          {subTab === 'stocks' && (
            <Button
              variant={lowOnly ? 'danger' : 'white'}
              size="sm"
              onClick={() => setLowOnly((v) => !v)}
              leftIcon={<Icon as={AlertTriangle} size={14} />}
            >
              {lowOnly ? 'Filter: Low Stock' : 'Low Stock Only'}
            </Button>
          )}
          {subTab === 'ledger' && (
            <div className="w-full sm:w-[190px]">
              <SearchableSelect
                options={[
                  { value: 'RECEIVING', label: 'RECEIVING (GR)' },
                  { value: 'ISSUE', label: 'ISSUE (Equipment)' },
                  { value: 'TRANSFER_OUT', label: 'TRANSFER OUT' },
                  { value: 'TRANSFER_IN', label: 'TRANSFER IN' },
                  { value: 'ADJUSTMENT', label: 'ADJUSTMENT' },
                  { value: 'VOID_REVERSAL', label: 'VOID REVERSAL' },
                ]}
                value={filterMvType}
                onChange={setFilterMvType}
                placeholder="All Movement Types"
              />
            </div>
          )}
        </div>

        {subTab === 'stocks' && canAdjust && (
          <Button
            variant={showAdjust ? 'white' : 'primary'}
            onClick={() => setShowAdjust((v) => !v)}
            leftIcon={<Icon as={showAdjust ? X : Sliders} size="sm" />}
          >
            {showAdjust ? 'Close Adjustment' : 'Stock Count / Adjust'}
          </Button>
        )}

        {subTab === 'flowmeters' && canRelocate && (
          <Button
            variant={showSwap ? 'white' : 'primary'}
            onClick={() => {
              setCalTarget(null);
              setRelocateTarget(null);
              setShowSwap((v) => !v);
              setSwapError('');
            }}
            leftIcon={<Icon as={showSwap ? X : ArrowLeftRight} size="sm" />}
          >
            {showSwap ? 'Close Swap Panel' : 'Swap Flowmeters Between Storages'}
          </Button>
        )}
      </Surface>

      {/* Stock Count Adjustment Form */}
      {subTab === 'stocks' && showAdjust && canAdjust && (
        <Surface elevation="md" className="p-5 sm:p-6 flex flex-col gap-4 relative z-10">
          <Heading as="h2" size="lg">
            Stock Count / Tank Dipping Adjustment
          </Heading>
          <form onSubmit={handleAdjustSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            <FormField label="Adjustment Date" required>
              <DateInput
                value={adjForm.adjustment_date}
                onChange={(e) => setAdjForm((p) => ({ ...p, adjustment_date: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Adjustment Time" required>
              <TimeInput
                value={adjForm.adjustment_time}
                onChange={(e) => setAdjForm((p) => ({ ...p, adjustment_time: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Storage" required>
              <SearchableSelect
                options={storageOpts}
                value={adjForm.storage_id}
                onChange={(val) => setAdjForm((p) => ({ ...p, storage_id: val }))}
                placeholder="Select Storage"
              />
            </FormField>
            <FormField label="Oil / Grease Product" required>
              <SearchableSelect
                options={productOpts}
                value={adjForm.product_id}
                onChange={(val) => setAdjForm((p) => ({ ...p, product_id: val }))}
                placeholder="Select Product"
              />
            </FormField>
            <FormField label="Actual Physical Balance (Dipping)" required>
              <NumberInput
                value={adjForm.actual_quantity}
                onChange={(str) => setAdjForm((p) => ({ ...p, actual_quantity: str }))}
                allowDecimal
                min={0}
              />
            </FormField>
            <div className="md:col-span-2 lg:col-span-5">
              <FormField label="Reason / Stock Count Reference" required>
                <TextInput
                  value={adjForm.notes}
                  onChange={(e) => setAdjForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Daily bulk tank dipping result / month-end sounding..."
                  required
                />
              </FormField>
            </div>
            {adjError && (
              <div className="md:col-span-2 lg:col-span-5 bg-danger-soft text-danger px-3.5 py-2.5 text-[12px] font-bold">
                {adjError}
              </div>
            )}
            <div className="md:col-span-2 lg:col-span-5 flex justify-end gap-2">
              <Button type="button" variant="white" onClick={() => setShowAdjust(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={adjBusy}>
                {adjBusy ? 'Saving...' : 'Save Adjustment'}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* SWAP 2 FLOWMETERS BETWEEN STORAGES */}
      {subTab === 'flowmeters' && showSwap && canRelocate && (
        <Surface elevation="md" className="p-5 sm:p-6 flex flex-col gap-5 relative z-10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Icon as={ArrowLeftRight} size="md" className="text-brand" />
              <div>
                <Heading as="h2" size="lg">
                  Swap Flowmeters Between Storages
                </Heading>
                <Text size="sm" tone="muted">
                  Atomically swap 2 flowmeters between storages (e.g. LT-01 &lt;-&gt; LT-02). Each meter keeps its physical totalizer and past transaction history stays intact.
                </Text>
              </div>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setShowSwap(false)}>
              <Icon as={X} size="sm" />
            </Button>
          </div>

          <form onSubmit={handleSwapSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            <FormField label="Flowmeter A (Storage 1)" required>
              <SearchableSelect
                options={fmAOpts}
                value={swapForm.flowmeter_a_id}
                onChange={handleSelectFmA}
                placeholder="Select Flowmeter A..."
              />
            </FormField>

            <FormField label="Flowmeter B (Storage 2 - Different)" required>
              <SearchableSelect
                options={fmBOpts}
                value={swapForm.flowmeter_b_id}
                onChange={handleSelectFmB}
                placeholder="Select Flowmeter B..."
              />
            </FormField>

            <FormField label="Effective Swap Date" required>
              <DateInput
                value={swapForm.effective_date}
                onChange={(e) => setSwapForm((p) => ({ ...p, effective_date: e.target.value }))}
                required
              />
            </FormField>

            <FormField label="Effective Swap Time" required>
              <TimeInput
                value={swapForm.effective_time}
                onChange={(e) => setSwapForm((p) => ({ ...p, effective_time: e.target.value }))}
                required
              />
            </FormField>

            {/* Visual Swap Preview */}
            {selectedFmA && selectedFmB && (
              <div className="md:col-span-2 lg:col-span-3 bg-sky-tint p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-surface p-3.5 shadow-xs flex flex-col gap-1">
                  <Text as="div" size="sm" weight="bold" tone="brand">
                    {selectedFmA.code} ({selectedFmA.product_code})
                  </Text>
                  <div className="flex items-center gap-1.5 text-[14px]">
                    <Badge variant="muted">{selectedFmA.storage_code}</Badge>
                    <Icon as={ArrowRight} size={14} className="text-ink-muted" />
                    <Badge variant="blue">{selectedFmB.storage_code}</Badge>
                  </div>
                  <Text as="div" size="sm" tone="muted">
                    Totalizer kept: {formatMeter(selectedFmA.current_reading)} {selectedFmA.uom}
                  </Text>
                </div>

                <div className="bg-surface p-3.5 shadow-xs flex flex-col gap-1">
                  <Text as="div" size="sm" weight="bold" tone="brand">
                    {selectedFmB.code} ({selectedFmB.product_code})
                  </Text>
                  <div className="flex items-center gap-1.5 text-[14px]">
                    <Badge variant="muted">{selectedFmB.storage_code}</Badge>
                    <Icon as={ArrowRight} size={14} className="text-ink-muted" />
                    <Badge variant="blue">{selectedFmA.storage_code}</Badge>
                  </div>
                  <Text as="div" size="sm" tone="muted">
                    Totalizer kept: {formatMeter(selectedFmB.current_reading)} {selectedFmB.uom}
                  </Text>
                </div>
              </div>
            )}

            <FormField
              label={`Verify Totalizer ${selectedFmA?.code || 'Meter A'} (Optional)`}
              helper="Leave unchanged if the physical reading has not changed."
            >
              <NumberInput
                value={swapForm.reading_a}
                onChange={(s) => setSwapForm((p) => ({ ...p, reading_a: s }))}
                allowDecimal
                min={0}
                suffix={selectedFmA?.uom || ''}
              />
            </FormField>

            <FormField
              label={`Verify Totalizer ${selectedFmB?.code || 'Meter B'} (Optional)`}
              helper="Leave unchanged if the physical reading has not changed."
            >
              <NumberInput
                value={swapForm.reading_b}
                onChange={(s) => setSwapForm((p) => ({ ...p, reading_b: s }))}
                allowDecimal
                min={0}
                suffix={selectedFmB?.uom || ''}
              />
            </FormField>

            <div className="flex items-center pt-5">
              <label className="flex items-start gap-2.5 cursor-pointer bg-canvas px-3 py-2.5 w-full">
                <Checkbox
                  checked={swapForm.swap_products}
                  onChange={(e) => setSwapForm((p) => ({ ...p, swap_products: e.target.checked }))}
                />
                <span className="text-[12px] text-ink-secondary leading-[1.4]">
                  <strong>Also swap assigned products</strong> (check if meters were flushed for the target tank&apos;s product)
                </span>
              </label>
            </div>

            <div className="md:col-span-2 lg:col-span-3">
              <FormField label="Field Swap Reason (Audit Trail)" required>
                <TextInput
                  value={swapForm.reason}
                  onChange={(e) => setSwapForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Example: LT-01 flowmeter display failed, temporarily swapped with standby LT-02 meter..."
                  required
                />
              </FormField>
            </div>

            {swapError && (
              <div className="md:col-span-2 lg:col-span-3 bg-danger-soft text-danger px-3.5 py-2.5 text-[12px] font-bold">
                {swapError}
              </div>
            )}

            <div className="md:col-span-2 lg:col-span-3 flex justify-end gap-2">
              <Button type="button" variant="white" onClick={() => setShowSwap(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={swapBusy || !selectedFmA || !selectedFmB}>
                {swapBusy ? 'Swapping...' : 'Confirm Flowmeter Swap'}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* RELOCATE SINGLE FLOWMETER TO ANOTHER STORAGE */}
      {subTab === 'flowmeters' && relocateTarget && canRelocate && (
        <Surface elevation="md" className="p-5 sm:p-6 flex flex-col gap-4 relative z-10">
          <div className="flex items-center justify-between gap-2">
            <div>
              <Heading as="h2" size="lg">
                Relocate Flowmeter: {relocateTarget.code}
              </Heading>
              <Text size="sm" tone="muted">
                Current location: <strong>{relocateTarget.storage_code}</strong> ({relocateTarget.storage_name}) &bull; Product:{' '}
                <strong>{relocateTarget.product_code}</strong> &bull; Totalizer:{' '}
                {formatMeter(relocateTarget.current_reading)} {relocateTarget.uom}
              </Text>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setRelocateTarget(null)}>
              <Icon as={X} size="sm" />
            </Button>
          </div>
          <form onSubmit={handleRelocateSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <FormField label="New Target Storage" required>
              <SearchableSelect
                options={storageOpts}
                value={relForm.target_storage_id}
                onChange={(val) => setRelForm((p) => ({ ...p, target_storage_id: val }))}
                placeholder="Select Target Storage"
              />
            </FormField>
            <FormField label="Assigned Product (Change if Flushed)">
              <SearchableSelect
                options={productOpts}
                value={relForm.target_product_id}
                onChange={(val) => setRelForm((p) => ({ ...p, target_product_id: val }))}
                placeholder="Keep same"
              />
            </FormField>
            <FormField label="Effective Date" required>
              <DateInput
                value={relForm.effective_date}
                onChange={(e) => setRelForm((p) => ({ ...p, effective_date: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Effective Time" required>
              <TimeInput
                value={relForm.effective_time}
                onChange={(e) => setRelForm((p) => ({ ...p, effective_time: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Totalizer Reading on Install">
              <NumberInput
                value={relForm.new_reading}
                onChange={(str) => setRelForm((p) => ({ ...p, new_reading: str }))}
                allowDecimal
                min={0}
                suffix={relocateTarget.uom}
              />
            </FormField>
            <div className="md:col-span-2 lg:col-span-4">
              <FormField label="Field Relocation Reason" required>
                <TextInput
                  value={relForm.reason}
                  onChange={(e) => setRelForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Example: Installed on LT-01 to replace leaking nozzle..."
                  required
                />
              </FormField>
            </div>
            {relError && (
              <div className="md:col-span-2 lg:col-span-4 bg-danger-soft text-danger px-3.5 py-2.5 text-[12px] font-bold">
                {relError}
              </div>
            )}
            <div className="md:col-span-2 lg:col-span-4 flex justify-end gap-2">
              <Button type="button" variant="white" onClick={() => setRelocateTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={relBusy}>
                {relBusy ? 'Relocating...' : 'Save Flowmeter Relocation'}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Flowmeter Calibration Form */}
      {subTab === 'flowmeters' && calTarget && canAdjust && (
        <Surface elevation="md" className="p-5 sm:p-6 flex flex-col gap-4 relative z-10">
          <div className="flex items-center justify-between gap-2">
            <div>
              <Heading as="h2" size="lg">
                Calibrate / Reset Flowmeter: {calTarget.code}
              </Heading>
              <Text size="sm" tone="muted">
                {calTarget.storage_code} &bull; {calTarget.product_name} &bull; Current reading:{' '}
                {formatMeter(calTarget.current_reading)} {calTarget.uom}
              </Text>
            </div>
            <Button variant="ghost" size="icon" onClick={() => setCalTarget(null)}>
              <Icon as={X} size="sm" />
            </Button>
          </div>
          <form onSubmit={handleCalibrateSubmit} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <FormField label="New Totalizer Reading" required>
              <NumberInput
                value={calForm.new_reading}
                onChange={(str) => setCalForm((p) => ({ ...p, new_reading: str }))}
                allowDecimal
                min={0}
                suffix={calTarget.uom}
              />
            </FormField>
            <FormField label="Calibration Date" required>
              <DateInput
                value={calForm.calibration_date}
                onChange={(e) => setCalForm((p) => ({ ...p, calibration_date: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Calibration Time" required>
              <TimeInput
                value={calForm.calibration_time}
                onChange={(e) => setCalForm((p) => ({ ...p, calibration_time: e.target.value }))}
                required
              />
            </FormField>
            <FormField label="Calibration Notes" required>
              <TextInput
                value={calForm.notes}
                onChange={(e) => setCalForm((p) => ({ ...p, notes: e.target.value }))}
                required
              />
            </FormField>
            {calError && (
              <div className="md:col-span-2 lg:col-span-4 bg-danger-soft text-danger px-3.5 py-2.5 text-[12px] font-bold">
                {calError}
              </div>
            )}
            <div className="md:col-span-2 lg:col-span-4 flex justify-end gap-2">
              <Button type="button" variant="white" onClick={() => setCalTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" disabled={calBusy}>
                {calBusy ? 'Saving...' : 'Save Calibration'}
              </Button>
            </div>
          </form>
        </Surface>
      )}

      {/* Active Tab Table */}
      {subTab === 'stocks' && (
        <DataTable
          title={`Oil & Grease Stock Balances by Storage (${stocksQ.total})`}
          columns={stockColumns}
          data={stocksQ.items}
          loading={stocksQ.loading}
          emptyText="No stock balances recorded yet."
          footer={
            <Pagination
              page={stocksQ.page}
              totalPages={stocksQ.totalPages}
              total={stocksQ.total}
              pageSize={stocksQ.pageSize}
              onPageChange={stocksQ.setPage}
            />
          }
        />
      )}

      {subTab === 'flowmeters' && (
        <>
          <DataTable
            title={`Active Flowmeters / Nozzles (${flowmetersQ.total})`}
            columns={fmColumns}
            data={flowmetersQ.items}
            loading={flowmetersQ.loading}
            emptyText="No flowmeters registered yet."
            footer={
              <Pagination
                page={flowmetersQ.page}
                totalPages={flowmetersQ.totalPages}
                total={flowmetersQ.total}
                pageSize={flowmetersQ.pageSize}
                onPageChange={flowmetersQ.setPage}
              />
            }
          />

          <DataTable
            title={`Flowmeter Swap, Relocation & Calibration History (${fmHistoryQ.total})`}
            columns={fmHistoryColumns}
            data={fmHistoryQ.items}
            loading={fmHistoryQ.loading}
            emptyText="No flowmeter relocation, swap, or calibration history yet."
            footer={
              <Pagination
                page={fmHistoryQ.page}
                totalPages={fmHistoryQ.totalPages}
                total={fmHistoryQ.total}
                pageSize={fmHistoryQ.pageSize}
                onPageChange={fmHistoryQ.setPage}
              />
            }
          />
        </>
      )}

      {subTab === 'ledger' && (
        <DataTable
          title={`Immutable Stock Ledger (${movementsQ.total})`}
          columns={mvColumns}
          data={movementsQ.items}
          loading={movementsQ.loading}
          emptyText="No stock movements recorded yet."
          footer={
            <Pagination
              page={movementsQ.page}
              totalPages={movementsQ.totalPages}
              total={movementsQ.total}
              pageSize={movementsQ.pageSize}
              onPageChange={movementsQ.setPage}
            />
          }
        />
      )}
    </div>
  );
}
