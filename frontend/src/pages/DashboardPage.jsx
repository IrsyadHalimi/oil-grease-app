import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Droplets,
  Gauge,
  Package,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Badge,
  Button,
  DateInput,
  Heading,
  Icon,
  Skeleton,
  StatCardSkeleton,
  Surface,
  Text,
} from '../components/atoms';
import { FormField, SearchableSelect, StatCard } from '../components/molecules';
import { useToast } from '../context/ToastContext';
import { usePersistedState } from '../hooks/usePersistedState';
import {
  CATEGORY_OPTIONS,
  STORAGE_TYPE_LABELS,
  formatCurrency,
  formatQty,
} from '../utils/format';

export function DashboardPage({ onNavigate }) {
  const toast = useToast();
  const [filters, setFilters] = usePersistedState('dashboard_filters', {
    site_id: '',
    storage_id: '',
    category: '',
    start_date: '',
    end_date: '',
  });
  const [sites, setSites] = useState([]);
  const [storages, setStorages] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      apiRequest('/masters/sites', { params: { page_size: 100 } }),
      apiRequest('/masters/storages', { params: { page_size: 100 } }),
    ])
      .then(([s, st]) => {
        setSites((s.items || []).map((i) => ({ value: i.id, label: i.name, description: i.code })));
        setStorages(
          (st.items || []).map((i) => ({
            value: i.id,
            label: `${i.code} — ${i.name}`,
            description: STORAGE_TYPE_LABELS[i.storage_type] || i.storage_type,
          }))
        );
      })
      .catch((err) => toast.error(err.message || 'Failed to load dashboard filters.'));
  }, [toast]);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiRequest('/analytics/overview', { params: filters });
      setAnalytics(data);
    } catch (err) {
      setAnalytics(null);
      toast.error(err.message || 'Failed to load analytics overview.');
    } finally {
      setLoading(false);
    }
  }, [filters, toast]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const kpis = analytics?.kpis || {};
  const stockByStorage = analytics?.stock_by_storage || [];
  const lowAlerts = analytics?.low_stock_alerts || [];
  const byProduct = analytics?.consumption_by_product || [];
  const maxProdQty = Math.max(...byProduct.map((p) => p.total_quantity), 1);
  const byEquipment = analytics?.consumption_by_equipment || [];
  const maxEqQty = Math.max(...byEquipment.map((e) => e.total_quantity), 1);
  const byCompartment = analytics?.consumption_by_compartment || [];
  const dailyTrend = analytics?.daily_trend || [];
  const maxDaily = Math.max(
    ...dailyTrend.map((d) => Math.max(d.issue_qty, d.transfer_qty, d.gr_qty)),
    1
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Filter Bar */}
      <Surface
        elevation="sm"
        className="p-4 sm:p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4 items-end relative z-20"
      >
        <FormField label="Mining Site">
          <SearchableSelect
            options={sites}
            value={filters.site_id}
            onChange={(val) => setFilters((p) => ({ ...p, site_id: val }))}
            placeholder="All Sites"
          />
        </FormField>

        <FormField label="Storage / Lube Truck">
          <SearchableSelect
            options={storages}
            value={filters.storage_id}
            onChange={(val) => setFilters((p) => ({ ...p, storage_id: val }))}
            placeholder="All Storages"
          />
        </FormField>

        <FormField label="Lubricant Category">
          <SearchableSelect
            options={CATEGORY_OPTIONS}
            value={filters.category}
            onChange={(val) => setFilters((p) => ({ ...p, category: val }))}
            placeholder="All Categories"
          />
        </FormField>

        <FormField label="From Date">
          <DateInput
            value={filters.start_date}
            onChange={(e) => setFilters((p) => ({ ...p, start_date: e.target.value }))}
          />
        </FormField>

        <FormField label="To Date">
          <DateInput
            value={filters.end_date}
            onChange={(e) => setFilters((p) => ({ ...p, end_date: e.target.value }))}
          />
        </FormField>

        <div className="flex items-center gap-2">
          <Button
            variant="white"
            fullWidth
            onClick={() =>
              setFilters({ site_id: '', storage_id: '', category: '', start_date: '', end_date: '' })
            }
          >
            Reset
          </Button>
          <Button variant="primary" size="icon" onClick={loadAnalytics} aria-label="Refresh analytics">
            <Icon as={RefreshCw} size="sm" />
          </Button>
        </div>
      </Surface>

      {/* 4 Symmetrical KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {loading ? (
          <>
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </>
        ) : (
          <>
            <StatCard
              label="Oil & Grease Stock"
              value={`${formatQty(kpis.total_oil_stock_liters)} L`}
              delta={`Grease: ${formatQty(kpis.total_grease_stock_kg, 'KG')} • ${kpis.low_stock_count || 0} low`}
              deltaVariant={(kpis.low_stock_count || 0) > 0 ? 'danger' : 'blue'}
              icon={Package}
              iconTone="text-brand"
            />
            <StatCard
              label="Total Flowmeter Issues"
              value={`${formatQty(kpis.total_issue_liters)} L`}
              delta={`${kpis.total_issue_count || 0} tx • ${formatCurrency(kpis.total_issue_cost)}`}
              deltaVariant="sky"
              icon={Droplets}
              iconTone="text-sky"
            />
            <StatCard
              label="GR & Storage Transfers"
              value={`${formatQty(kpis.total_transfer_qty)} L/Kg`}
              delta={`GR Received: ${formatQty(kpis.total_gr_qty)} (${kpis.total_gr_count || 0} DO)`}
              deltaVariant="blue"
              icon={ArrowLeftRight}
              iconTone="text-brand"
            />
            <StatCard
              label="Flowmeters & Continuity"
              value={`${kpis.active_flowmeters || 0} Meters`}
              delta={
                (kpis.meter_gap_count || 0) > 0
                  ? `${kpis.meter_gap_count} Meter Gaps (+${formatQty(kpis.meter_gap_volume)})`
                  : '100% Continuous (0 Gaps)'
              }
              deltaVariant={(kpis.meter_gap_count || 0) > 0 ? 'danger' : 'blue'}
              icon={Gauge}
              iconTone={(kpis.meter_gap_count || 0) > 0 ? 'text-danger' : 'text-sky'}
            />
          </>
        )}
      </div>

      {/* Low Stock Alert Strip */}
      {!loading && lowAlerts.length > 0 && (
        <Surface elevation="sm" className="p-4 sm:p-5 bg-surface flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Icon as={AlertTriangle} size="sm" className="text-danger" />
              <Heading as="h2" size="lg">
                Low Stock Alerts ({lowAlerts.length})
              </Heading>
            </div>
            <Button variant="white" size="sm" onClick={() => onNavigate?.('transfers')}>
              Refill / Transfer Now
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {lowAlerts.map((item, idx) => (
              <div key={idx} className="bg-danger-soft px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <Text as="div" size="md" weight="bold" tone="danger" className="truncate">
                    {item.storage_code} — {item.product_code}
                  </Text>
                  <Text as="div" size="sm" tone="secondary" className="truncate">
                    {item.product_name}
                  </Text>
                </div>
                <div className="text-right shrink-0">
                  <Text as="div" size="md" weight="bold" tone="danger">
                    {formatQty(item.quantity, item.uom)}
                  </Text>
                  <Text as="div" size="sm" tone="muted">
                    Min: {formatQty(item.min_stock_level)}
                  </Text>
                </div>
              </div>
            ))}
          </div>
        </Surface>
      )}

      {/* Storage Capacity & Stock Summary Grid */}
      <Surface elevation="sm" className="p-4 sm:p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <Heading as="h2" size="lg">
              Stock Summary by Storage
            </Heading>
            <Text size="sm" tone="muted">
              Current balances across Main Warehouse, Workshop Lube Bays, and Mobile Lube Trucks
            </Text>
          </div>
          <Button variant="white" size="sm" onClick={() => onNavigate?.('inventory')}>
            Open Stock Ledger
          </Button>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
            {stockByStorage.map((st) => {
              const fillPct = Math.min(100, Math.round(((st.oil_liters + st.grease_kg) / Math.max(st.capacity_liters, 1)) * 100));
              return (
                <div key={st.storage_id} className="bg-canvas p-4 flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <Text as="span" size="md" weight="bold" tone="primary">
                      {st.storage_code}
                    </Text>
                    <Badge variant={st.storage_type === 'MAIN_WAREHOUSE' ? 'blue' : 'sky'}>
                      {STORAGE_TYPE_LABELS[st.storage_type] || st.storage_type}
                    </Badge>
                  </div>
                  <Text as="div" size="sm" tone="secondary" className="truncate">
                    {st.storage_name}
                  </Text>
                  <div className="flex items-baseline justify-between gap-2 mt-1">
                    <Text as="span" size="lg" weight="bold" tone="primary">
                      {formatQty(st.oil_liters)} L
                    </Text>
                    <Text as="span" size="sm" tone="muted">
                      Grease: {formatQty(st.grease_kg, 'KG')}
                    </Text>
                  </div>
                  <div className="w-full h-2 bg-muted-bg">
                    <div className="h-full bg-sky" style={{ width: `${fillPct}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[12px] text-ink-muted">
                    <span>Utilization {fillPct}%</span>
                    <span>Cap: {formatQty(st.capacity_liters)} L</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Surface>

      {/* Charts Grid: Product Consumption & Top Heavy Equipment */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Consumption by Product */}
        <Surface elevation="sm" className="p-4 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <Heading as="h2" size="lg">
                Consumption by Lubricant Product
              </Heading>
              <Text size="sm" tone="muted">
                Flowmeter issue volume grouped by Oil &amp; Grease catalog
              </Text>
            </div>
            <Icon as={Droplets} size="sm" className="text-sky" />
          </div>

          {loading ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : byProduct.length === 0 ? (
            <div className="bg-canvas p-6 text-center text-[14px] text-ink-muted">
              No consumption data for this period.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {byProduct.map((p) => {
                const pct = Math.max(4, Math.round((p.total_quantity / maxProdQty) * 100));
                return (
                  <div key={p.product_code} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="font-bold text-ink truncate">
                        {p.product_code} — {p.product_name}
                      </span>
                      <span className="font-bold text-brand shrink-0">
                        {formatQty(p.total_quantity, p.uom)} ({formatCurrency(p.total_cost)})
                      </span>
                    </div>
                    <div className="w-full h-3 bg-canvas">
                      <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>

        {/* Top Heavy Equipment Consumption */}
        <Surface elevation="sm" className="p-4 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <Heading as="h2" size="lg">
                Top Equipment Consumption
              </Heading>
              <Text size="sm" tone="muted">
                Excavators, Dump Trucks, and Dozers with the highest refill volume
              </Text>
            </div>
            <Icon as={Wrench} size="sm" className="text-brand" />
          </div>

          {loading ? (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
            </div>
          ) : byEquipment.length === 0 ? (
            <div className="bg-canvas p-6 text-center text-[14px] text-ink-muted">
              No equipment consumption data for this period.
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {byEquipment.map((eq) => {
                const pct = Math.max(4, Math.round((eq.total_quantity / maxEqQty) * 100));
                return (
                  <div key={eq.unit_code} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="font-bold text-ink truncate">
                        {eq.unit_code} ({eq.brand_model}) &bull; HM {eq.last_hm}
                      </span>
                      <span className="font-bold text-sky-hover shrink-0">
                        {formatQty(eq.total_quantity)} L/Kg ({eq.issue_count}x)
                      </span>
                    </div>
                    <div className="w-full h-3 bg-canvas">
                      <div className="h-full bg-sky" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Surface>
      </div>

      {/* Bottom Row: Daily Flow Trend & Compartment Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Surface elevation="sm" className="p-4 sm:p-6 flex flex-col gap-4 lg:col-span-2">
          <div>
            <Heading as="h2" size="lg">
              Daily Activity Trend (Issues vs Transfers vs GR)
            </Heading>
            <Text size="sm" tone="muted">
              Daily comparison of incoming receipts, inter-storage transfers, and equipment issues
            </Text>
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : dailyTrend.length === 0 ? (
            <div className="bg-canvas p-6 text-center text-[14px] text-ink-muted">
              No activity recorded in this date range.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {dailyTrend.map((d) => (
                <div key={d.date} className="bg-canvas p-3 flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="font-bold text-ink">{d.date}</span>
                    <div className="flex flex-wrap gap-3">
                      <span className="text-brand font-bold">GR: {formatQty(d.gr_qty)}</span>
                      <span className="text-sky-hover font-bold">TRF: {formatQty(d.transfer_qty)}</span>
                      <span className="text-ink font-bold">ISS: {formatQty(d.issue_qty)}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="h-2 bg-surface">
                      <div
                        className="h-full bg-brand"
                        style={{ width: `${Math.round((d.gr_qty / maxDaily) * 100)}%` }}
                      />
                    </div>
                    <div className="h-2 bg-surface">
                      <div
                        className="h-full bg-sky"
                        style={{ width: `${Math.round((d.transfer_qty / maxDaily) * 100)}%` }}
                      />
                    </div>
                    <div className="h-2 bg-surface">
                      <div
                        className="h-full bg-ink"
                        style={{ width: `${Math.round((d.issue_qty / maxDaily) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Surface>

        <Surface elevation="sm" className="p-4 sm:p-6 flex flex-col gap-4">
          <div>
            <Heading as="h2" size="lg">
              Consumption by Compartment
            </Heading>
            <Text size="sm" tone="muted">
              Breakdown across Engine, Hydraulic, Transmission, and Grease Points
            </Text>
          </div>
          {loading ? (
            <Skeleton className="h-44 w-full" />
          ) : byCompartment.length === 0 ? (
            <div className="bg-canvas p-6 text-center text-[14px] text-ink-muted">
              No compartment data yet.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {byCompartment.map((c) => (
                <div
                  key={c.compartment}
                  className="bg-canvas px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div>
                    <Text as="div" size="md" weight="bold" tone="primary">
                      {c.compartment}
                    </Text>
                    <Text as="div" size="sm" tone="muted">
                      {c.issue_count} transactions &bull; {formatCurrency(c.total_cost)}
                    </Text>
                  </div>
                  <Badge variant="sky">{formatQty(c.total_quantity)}</Badge>
                </div>
              ))}
            </div>
          )}
        </Surface>
      </div>
    </div>
  );
}
