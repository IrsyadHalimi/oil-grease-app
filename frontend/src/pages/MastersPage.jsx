import { useEffect, useState } from 'react';
import { Building2, Droplets, Gauge, Plus, Truck, Warehouse, Wrench } from 'lucide-react';
import { apiRequest } from '../api/client';
import {
  Badge,
  Button,
  Heading,
  Icon,
  NumberInput,
  Surface,
  TextInput,
} from '../components/atoms';
import { FormField, Pagination, SearchableSelect } from '../components/molecules';
import { DataTable } from '../components/organisms';
import { usePaginatedQuery } from '../hooks/usePaginatedQuery';
import { usePersistedState } from '../hooks/usePersistedState';
import {
  CATEGORY_OPTIONS,
  STORAGE_TYPE_LABELS,
  formatCurrency,
  formatMeter,
  formatQty,
} from '../utils/format';

export function MastersPage() {
  const [tab, setTab] = usePersistedState('masters_subtab', 'storages');
  const [sites, setSites] = useState([]);
  const [storages, setStorages] = useState([]);
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const reloadDropdowns = () => {
    Promise.all([
      apiRequest('/masters/sites', { params: { page_size: 100 } }),
      apiRequest('/masters/storages', { params: { page_size: 100 } }),
      apiRequest('/masters/products', { params: { page_size: 100 } }),
    ])
      .then(([s, st, pr]) => {
        setSites(s.items || []);
        setStorages(st.items || []);
        setProducts(pr.items || []);
      })
      .catch(() => {});
  };

  useEffect(() => {
    reloadDropdowns();
  }, []);

  const storagesQ = usePaginatedQuery('/masters/storages', { pageSize: 10, enabled: tab === 'storages' });
  const flowmetersQ = usePaginatedQuery('/masters/flowmeters', { pageSize: 10, enabled: tab === 'flowmeters' });
  const productsQ = usePaginatedQuery('/masters/products', { pageSize: 10, enabled: tab === 'products' });
  const equipmentsQ = usePaginatedQuery('/masters/equipments', { pageSize: 10, enabled: tab === 'equipments' });
  const suppliersQ = usePaginatedQuery('/masters/suppliers', { pageSize: 10, enabled: tab === 'suppliers' });
  const sitesQ = usePaginatedQuery('/masters/sites', { pageSize: 10, enabled: tab === 'sites' });

  // Forms
  const [stForm, setStForm] = useState({ code: '', name: '', site_id: '', storage_type: 'LUBE_TRUCK', capacity_liters: '3500', location_area: '' });
  const [fmForm, setFmForm] = useState({ code: '', name: '', storage_id: '', product_id: '', serial_number: '', current_reading: '0' });
  const [prForm, setPrForm] = useState({ code: '', name: '', category: 'ENGINE_OIL', viscosity_grade: '', brand: '', uom: 'LITER', min_stock_level: '200', unit_price: '60000' });
  const [eqForm, setEqForm] = useState({ unit_code: '', unit_type: 'DUMP_TRUCK', brand_model: '', site_id: '', last_hm: '0', last_km: '0' });
  const [supForm, setSupForm] = useState({ code: '', name: '', contact_person: '', phone: '', email: '' });
  const [siteForm, setSiteForm] = useState({ code: '', name: '', region: '' });

  const submitMaster = async (e, endpoint, body, onSuccess) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await apiRequest(endpoint, { method: 'POST', body });
      onSuccess();
      reloadDropdowns();
    } catch (err) {
      setError(err.message || 'Failed to save master data');
    } finally {
      setSaving(false);
    }
  };

  const siteOpts = sites.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}` }));
  const storageOpts = storages.map((s) => ({ value: s.id, label: `${s.code} — ${s.name}`, description: STORAGE_TYPE_LABELS[s.storage_type] }));
  const productOpts = products.map((p) => ({ value: p.id, label: `${p.code} — ${p.name}`, description: p.uom }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'storages', label: 'Storages & Lube Trucks', icon: Warehouse },
          { key: 'flowmeters', label: 'Flowmeters / Nozzles', icon: Gauge },
          { key: 'products', label: 'Oil & Grease Products', icon: Droplets },
          { key: 'equipments', label: 'Heavy Equipment', icon: Wrench },
          { key: 'suppliers', label: 'Suppliers', icon: Truck },
          { key: 'sites', label: 'Mining Sites', icon: Building2 },
        ].map((t) => (
          <Button
            key={t.key}
            variant={tab === t.key ? 'primary' : 'white'}
            onClick={() => {
              setTab(t.key);
              setError('');
            }}
            leftIcon={<Icon as={t.icon} size="sm" />}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {error && (
        <div className="bg-danger-soft text-danger px-4 py-2.5 text-[12px] font-bold">{error}</div>
      )}

      {/* 1. STORAGES */}
      {tab === 'storages' && (
        <>
          <Surface elevation="sm" className="p-5 flex flex-col gap-4 relative z-20">
            <Heading as="h2" size="lg">Add Storage / Warehouse / Lube Truck</Heading>
            <form
              onSubmit={(e) =>
                submitMaster(
                  e,
                  '/masters/storages',
                  { ...stForm, capacity_liters: Number(stForm.capacity_liters || 1000) },
                  () => {
                    setStForm({ code: '', name: '', site_id: stForm.site_id, storage_type: 'LUBE_TRUCK', capacity_liters: '3500', location_area: '' });
                    storagesQ.refetch();
                  }
                )
              }
              className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3 items-end"
            >
              <FormField label="Storage Code" required>
                <TextInput value={stForm.code} onChange={(e) => setStForm((p) => ({ ...p, code: e.target.value }))} placeholder="LT-03" required />
              </FormField>
              <FormField label="Storage Name" required>
                <TextInput value={stForm.name} onChange={(e) => setStForm((p) => ({ ...p, name: e.target.value }))} placeholder="Mobile Lube Truck LT-03" required />
              </FormField>
              <FormField label="Site" required>
                <SearchableSelect options={siteOpts} value={stForm.site_id} onChange={(v) => setStForm((p) => ({ ...p, site_id: v }))} placeholder="Select Site" />
              </FormField>
              <FormField label="Storage Type" required>
                <SearchableSelect
                  options={Object.entries(STORAGE_TYPE_LABELS).map(([value, label]) => ({ value, label }))}
                  value={stForm.storage_type}
                  onChange={(v) => setStForm((p) => ({ ...p, storage_type: v || 'LUBE_TRUCK' }))}
                />
              </FormField>
              <FormField label="Capacity (L)" required>
                <NumberInput value={stForm.capacity_liters} onChange={(s) => setStForm((p) => ({ ...p, capacity_liters: s }))} suffix="L" />
              </FormField>
              <Button type="submit" variant="primary" disabled={saving} leftIcon={<Icon as={Plus} size="sm" />}>
                Save
              </Button>
            </form>
          </Surface>
          <DataTable
            title={`Storages (${storagesQ.total})`}
            loading={storagesQ.loading}
            data={storagesQ.items}
            columns={[
              { key: 'code', label: 'Code', render: (v) => <span className="font-bold text-brand">{v}</span> },
              { key: 'name', label: 'Storage Name' },
              { key: 'storage_type', label: 'Type', render: (v) => <Badge variant={v === 'MAIN_WAREHOUSE' ? 'blue' : 'sky'}>{STORAGE_TYPE_LABELS[v] || v}</Badge> },
              { key: 'site_name', label: 'Site' },
              { key: 'capacity_liters', label: 'Capacity', render: (v) => formatQty(v, 'L') },
              { key: 'location_area', label: 'Area', render: (v) => v || '-' },
            ]}
            footer={<Pagination page={storagesQ.page} totalPages={storagesQ.totalPages} total={storagesQ.total} pageSize={storagesQ.pageSize} onPageChange={storagesQ.setPage} />}
          />
        </>
      )}

      {/* 2. FLOWMETERS */}
      {tab === 'flowmeters' && (
        <>
          <Surface elevation="sm" className="p-5 flex flex-col gap-4 relative z-20">
            <Heading as="h2" size="lg">Add Flowmeter / Dispenser Nozzle</Heading>
            <form
              onSubmit={(e) =>
                submitMaster(
                  e,
                  '/masters/flowmeters',
                  { ...fmForm, current_reading: Number(fmForm.current_reading || 0) },
                  () => {
                    setFmForm({ code: '', name: '', storage_id: fmForm.storage_id, product_id: '', serial_number: '', current_reading: '0' });
                    flowmetersQ.refetch();
                  }
                )
              }
              className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3 items-end"
            >
              <FormField label="Flowmeter Code" required>
                <TextInput value={fmForm.code} onChange={(e) => setFmForm((p) => ({ ...p, code: e.target.value }))} placeholder="FM-LT02-GRS" required />
              </FormField>
              <FormField label="Nozzle / Pump Name" required>
                <TextInput value={fmForm.name} onChange={(e) => setFmForm((p) => ({ ...p, name: e.target.value }))} placeholder="LT-02 Grease Meter" required />
              </FormField>
              <FormField label="Assigned Storage" required>
                <SearchableSelect options={storageOpts} value={fmForm.storage_id} onChange={(v) => setFmForm((p) => ({ ...p, storage_id: v }))} placeholder="Select Storage" />
              </FormField>
              <FormField label="Dedicated Product" required>
                <SearchableSelect options={productOpts} value={fmForm.product_id} onChange={(v) => setFmForm((p) => ({ ...p, product_id: v }))} placeholder="Select Product" />
              </FormField>
              <FormField label="Initial Reading">
                <NumberInput value={fmForm.current_reading} onChange={(s) => setFmForm((p) => ({ ...p, current_reading: s }))} allowDecimal />
              </FormField>
              <Button type="submit" variant="primary" disabled={saving} leftIcon={<Icon as={Plus} size="sm" />}>
                Save
              </Button>
            </form>
          </Surface>
          <DataTable
            title={`Flowmeters (${flowmetersQ.total})`}
            loading={flowmetersQ.loading}
            data={flowmetersQ.items}
            columns={[
              { key: 'code', label: 'Code', render: (v) => <span className="font-bold text-brand">{v}</span> },
              { key: 'name', label: 'Flowmeter Name' },
              { key: 'storage_code', label: 'Storage', render: (_, r) => `${r.storage_code} (${r.storage_name})` },
              { key: 'product_code', label: 'Product', render: (_, r) => `${r.product_code} — ${r.product_name}` },
              { key: 'current_reading', label: 'Totalizer', render: (_, r) => `${formatMeter(r.current_reading)} ${r.uom}` },
            ]}
            footer={<Pagination page={flowmetersQ.page} totalPages={flowmetersQ.totalPages} total={flowmetersQ.total} pageSize={flowmetersQ.pageSize} onPageChange={flowmetersQ.setPage} />}
          />
        </>
      )}

      {/* 3. PRODUCTS */}
      {tab === 'products' && (
        <>
          <Surface elevation="sm" className="p-5 flex flex-col gap-4 relative z-20">
            <Heading as="h2" size="lg">Add Oil &amp; Grease Product</Heading>
            <form
              onSubmit={(e) =>
                submitMaster(
                  e,
                  '/masters/products',
                  {
                    ...prForm,
                    min_stock_level: Number(prForm.min_stock_level || 0),
                    unit_price: Number(prForm.unit_price || 0),
                  },
                  () => {
                    setPrForm({ code: '', name: '', category: 'ENGINE_OIL', viscosity_grade: '', brand: '', uom: 'LITER', min_stock_level: '200', unit_price: '60000' });
                    productsQ.refetch();
                  }
                )
              }
              className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-3 items-end"
            >
              <FormField label="Product Code" required>
                <TextInput value={prForm.code} onChange={(e) => setPrForm((p) => ({ ...p, code: e.target.value }))} placeholder="OIL-85W140" required />
              </FormField>
              <FormField label="Product Name" required>
                <TextInput value={prForm.name} onChange={(e) => setPrForm((p) => ({ ...p, name: e.target.value }))} placeholder="Gear Oil SAE 85W-140 GL-5" required />
              </FormField>
              <FormField label="Category" required>
                <SearchableSelect options={CATEGORY_OPTIONS} value={prForm.category} onChange={(v) => setPrForm((p) => ({ ...p, category: v || 'ENGINE_OIL' }))} />
              </FormField>
              <FormField label="Viscosity / NLGI" required>
                <TextInput value={prForm.viscosity_grade} onChange={(e) => setPrForm((p) => ({ ...p, viscosity_grade: e.target.value }))} placeholder="SAE 85W-140" required />
              </FormField>
              <FormField label="Unit (UOM)" required>
                <SearchableSelect
                  options={[{ value: 'LITER', label: 'LITER' }, { value: 'KG', label: 'KG (Grease)' }]}
                  value={prForm.uom}
                  onChange={(v) => setPrForm((p) => ({ ...p, uom: v || 'LITER' }))}
                />
              </FormField>
              <FormField label="Min. Stock Alert">
                <NumberInput value={prForm.min_stock_level} onChange={(s) => setPrForm((p) => ({ ...p, min_stock_level: s }))} />
              </FormField>
              <FormField label="Unit Price (IDR)">
                <NumberInput value={prForm.unit_price} onChange={(s) => setPrForm((p) => ({ ...p, unit_price: s }))} prefix="Rp" />
              </FormField>
              <Button type="submit" variant="primary" disabled={saving} leftIcon={<Icon as={Plus} size="sm" />}>
                Save Product
              </Button>
            </form>
          </Surface>
          <DataTable
            title={`Lubricant Product Catalog (${productsQ.total})`}
            loading={productsQ.loading}
            data={productsQ.items}
            columns={[
              { key: 'code', label: 'Code', render: (v) => <span className="font-bold text-brand">{v}</span> },
              { key: 'name', label: 'Product Name' },
              { key: 'category', label: 'Category', render: (v) => <Badge variant="sky">{v}</Badge> },
              { key: 'viscosity_grade', label: 'Grade' },
              { key: 'uom', label: 'UOM' },
              { key: 'min_stock_level', label: 'Min. Stock', render: (_, r) => formatQty(r.min_stock_level, r.uom) },
              { key: 'unit_price', label: 'Unit Price', render: (v) => formatCurrency(v) },
            ]}
            footer={<Pagination page={productsQ.page} totalPages={productsQ.totalPages} total={productsQ.total} pageSize={productsQ.pageSize} onPageChange={productsQ.setPage} />}
          />
        </>
      )}

      {/* 4. EQUIPMENTS */}
      {tab === 'equipments' && (
        <>
          <Surface elevation="sm" className="p-5 flex flex-col gap-4 relative z-20">
            <Heading as="h2" size="lg">Add Heavy Equipment Unit</Heading>
            <form
              onSubmit={(e) =>
                submitMaster(
                  e,
                  '/masters/equipments',
                  { ...eqForm, last_hm: Number(eqForm.last_hm || 0), last_km: Number(eqForm.last_km || 0) },
                  () => {
                    setEqForm({ unit_code: '', unit_type: 'DUMP_TRUCK', brand_model: '', site_id: eqForm.site_id, last_hm: '0', last_km: '0' });
                    equipmentsQ.refetch();
                  }
                )
              }
              className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3 items-end"
            >
              <FormField label="Unit Code" required>
                <TextInput value={eqForm.unit_code} onChange={(e) => setEqForm((p) => ({ ...p, unit_code: e.target.value }))} placeholder="DT-105" required />
              </FormField>
              <FormField label="Unit Type" required>
                <SearchableSelect
                  options={[
                    { value: 'EXCAVATOR', label: 'Excavator' },
                    { value: 'DUMP_TRUCK', label: 'Dump Truck' },
                    { value: 'BULLDOZER', label: 'Bulldozer' },
                    { value: 'MOTOR_GRADER', label: 'Motor Grader' },
                    { value: 'WHEEL_LOADER', label: 'Wheel Loader' },
                    { value: 'SUPPORT', label: 'Support Unit' },
                  ]}
                  value={eqForm.unit_type}
                  onChange={(v) => setEqForm((p) => ({ ...p, unit_type: v || 'DUMP_TRUCK' }))}
                />
              </FormField>
              <FormField label="Brand & Model" required>
                <TextInput value={eqForm.brand_model} onChange={(e) => setEqForm((p) => ({ ...p, brand_model: e.target.value }))} placeholder="Komatsu HD785-7" required />
              </FormField>
              <FormField label="Site" required>
                <SearchableSelect options={siteOpts} value={eqForm.site_id} onChange={(v) => setEqForm((p) => ({ ...p, site_id: v }))} placeholder="Select Site" />
              </FormField>
              <FormField label="Initial HM">
                <NumberInput value={eqForm.last_hm} onChange={(s) => setEqForm((p) => ({ ...p, last_hm: s }))} allowDecimal suffix="HM" />
              </FormField>
              <Button type="submit" variant="primary" disabled={saving} leftIcon={<Icon as={Plus} size="sm" />}>
                Save
              </Button>
            </form>
          </Surface>
          <DataTable
            title={`Heavy Equipment Fleet (${equipmentsQ.total})`}
            loading={equipmentsQ.loading}
            data={equipmentsQ.items}
            columns={[
              { key: 'unit_code', label: 'Unit Code', render: (v) => <span className="font-bold text-brand">{v}</span> },
              { key: 'unit_type', label: 'Type', render: (v) => <Badge variant="sky">{v}</Badge> },
              { key: 'brand_model', label: 'Brand / Model' },
              { key: 'site_name', label: 'Site' },
              { key: 'last_hm', label: 'Last HM', render: (v) => `${v} HM` },
              { key: 'last_km', label: 'Last KM', render: (v) => `${v} KM` },
            ]}
            footer={<Pagination page={equipmentsQ.page} totalPages={equipmentsQ.totalPages} total={equipmentsQ.total} pageSize={equipmentsQ.pageSize} onPageChange={equipmentsQ.setPage} />}
          />
        </>
      )}

      {/* 5. SUPPLIERS */}
      {tab === 'suppliers' && (
        <>
          <Surface elevation="sm" className="p-5 flex flex-col gap-4">
            <Heading as="h2" size="lg">Add Lubricant Supplier</Heading>
            <form
              onSubmit={(e) =>
                submitMaster(e, '/masters/suppliers', supForm, () => {
                  setSupForm({ code: '', name: '', contact_person: '', phone: '', email: '' });
                  suppliersQ.refetch();
                })
              }
              className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3 items-end"
            >
              <FormField label="Code" required>
                <TextInput value={supForm.code} onChange={(e) => setSupForm((p) => ({ ...p, code: e.target.value }))} placeholder="SUP-EXX" required />
              </FormField>
              <FormField label="Supplier Name" required>
                <TextInput value={supForm.name} onChange={(e) => setSupForm((p) => ({ ...p, name: e.target.value }))} placeholder="PT ExxonMobil Indonesia" required />
              </FormField>
              <FormField label="Contact Person">
                <TextInput value={supForm.contact_person} onChange={(e) => setSupForm((p) => ({ ...p, contact_person: e.target.value }))} placeholder="Contact name" />
              </FormField>
              <FormField label="Phone">
                <TextInput value={supForm.phone} onChange={(e) => setSupForm((p) => ({ ...p, phone: e.target.value }))} placeholder="0542-..." />
              </FormField>
              <FormField label="Email">
                <TextInput value={supForm.email} onChange={(e) => setSupForm((p) => ({ ...p, email: e.target.value }))} placeholder="sales@vendor.co.id" />
              </FormField>
              <Button type="submit" variant="primary" disabled={saving} leftIcon={<Icon as={Plus} size="sm" />}>
                Save
              </Button>
            </form>
          </Surface>
          <DataTable
            title={`Suppliers (${suppliersQ.total})`}
            loading={suppliersQ.loading}
            data={suppliersQ.items}
            columns={[
              { key: 'code', label: 'Code', render: (v) => <span className="font-bold text-brand">{v}</span> },
              { key: 'name', label: 'Supplier Name' },
              { key: 'contact_person', label: 'Contact', render: (v) => v || '-' },
              { key: 'phone', label: 'Phone', render: (v) => v || '-' },
              { key: 'email', label: 'Email', render: (v) => v || '-' },
            ]}
            footer={<Pagination page={suppliersQ.page} totalPages={suppliersQ.totalPages} total={suppliersQ.total} pageSize={suppliersQ.pageSize} onPageChange={suppliersQ.setPage} />}
          />
        </>
      )}

      {/* 6. SITES */}
      {tab === 'sites' && (
        <>
          <Surface elevation="sm" className="p-5 flex flex-col gap-4">
            <Heading as="h2" size="lg">Add Mining Site</Heading>
            <form
              onSubmit={(e) =>
                submitMaster(e, '/masters/sites', siteForm, () => {
                  setSiteForm({ code: '', name: '', region: '' });
                  sitesQ.refetch();
                })
              }
              className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
            >
              <FormField label="Site Code" required>
                <TextInput value={siteForm.code} onChange={(e) => setSiteForm((p) => ({ ...p, code: e.target.value }))} placeholder="SITE-BTM" required />
              </FormField>
              <FormField label="Site Name" required>
                <TextInput value={siteForm.name} onChange={(e) => setSiteForm((p) => ({ ...p, name: e.target.value }))} placeholder="Pit Bontang" required />
              </FormField>
              <FormField label="Region / Province">
                <TextInput value={siteForm.region} onChange={(e) => setSiteForm((p) => ({ ...p, region: e.target.value }))} placeholder="East Kalimantan" />
              </FormField>
              <Button type="submit" variant="primary" disabled={saving} leftIcon={<Icon as={Plus} size="sm" />}>
                Save Site
              </Button>
            </form>
          </Surface>
          <DataTable
            title={`Mining Sites (${sitesQ.total})`}
            loading={sitesQ.loading}
            data={sitesQ.items}
            columns={[
              { key: 'code', label: 'Code', render: (v) => <span className="font-bold text-brand">{v}</span> },
              { key: 'name', label: 'Site Name' },
              { key: 'region', label: 'Region', render: (v) => v || '-' },
              { key: 'is_active', label: 'Status', render: (v) => <Badge variant={v ? 'blue' : 'muted'}>{v ? 'Active' : 'Inactive'}</Badge> },
            ]}
            footer={<Pagination page={sitesQ.page} totalPages={sitesQ.totalPages} total={sitesQ.total} pageSize={sitesQ.pageSize} onPageChange={sitesQ.setPage} />}
          />
        </>
      )}
    </div>
  );
}
