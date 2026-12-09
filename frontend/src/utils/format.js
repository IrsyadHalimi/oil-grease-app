export function formatCurrency(amount, currency = 'IDR') {
  const num = Number(amount || 0);
  if (currency === 'IDR') {
    return `Rp ${Math.round(num).toLocaleString('id-ID')}`;
  }
  return `${currency} ${num.toLocaleString('en-US')}`;
}

export function formatQty(val, uom = '') {
  const num = Number(val || 0);
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 2,
  });
  return uom ? `${formatted} ${uom}` : formatted;
}

export function formatMeter(val) {
  const num = Number(val || 0);
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  });
}

export function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export function nowTimeISO() {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function formatTime(val) {
  if (!val) return '--:--';
  const str = String(val);
  return str.length >= 5 ? str.slice(0, 5) : str;
}

export function getInitials(name = '') {
  return (
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((s) => s[0].toUpperCase())
      .join('') || 'OP'
  );
}

export function getStatusBadgeVariant(status) {
  switch (status) {
    case 'POSTED':
    case 'RECEIVING':
    case 'TRANSFER_IN':
    case 'MAIN_WAREHOUSE':
    case 'SWAP':
      return 'blue';
    case 'ISSUE':
    case 'TRANSFER_OUT':
    case 'LUBE_STATION':
    case 'LUBE_TRUCK':
    case 'SHIFT_1':
    case 'SHIFT_2':
    case 'RELOCATE':
    case 'CALIBRATE':
    case 'PRODUCT_CHANGE':
      return 'sky';
    case 'VOIDED':
    case 'VOID_REVERSAL':
    case 'LOW_STOCK':
    case 'GAP':
      return 'danger';
    default:
      return 'muted';
  }
}

export const STORAGE_TYPE_LABELS = {
  MAIN_WAREHOUSE: 'Main Warehouse',
  LUBE_STATION: 'Lube Station / Bay',
  LUBE_TRUCK: 'Mobile Lube Truck',
  SATELLITE_STORAGE: 'Satellite Storage',
};

export const COMPARTMENT_OPTIONS = [
  { value: 'ENGINE', label: 'Engine' },
  { value: 'HYDRAULIC', label: 'Hydraulic System' },
  { value: 'TRANSMISSION', label: 'Transmission' },
  { value: 'FINAL_DRIVE', label: 'Final Drive' },
  { value: 'DIFFERENTIAL', label: 'Differential' },
  { value: 'SWING_MOTOR', label: 'Swing Motor' },
  { value: 'GREASE_POINT', label: 'Grease Point / Pin & Bearing' },
  { value: 'RADIATOR_COOLANT', label: 'Radiator / Coolant' },
  { value: 'PTO_PUMP', label: 'PTO / Pump Drive' },
];

export const SERVICE_TYPE_OPTIONS = [
  { value: 'TOP_UP', label: 'Daily Top-Up' },
  { value: 'PERIODIC_SERVICE', label: 'Periodic Service (PS)' },
  { value: 'BREAKDOWN_REPAIR', label: 'Breakdown / Repair' },
  { value: 'FLUSHING', label: 'Flushing / Oil Change' },
];

export const PACKAGING_OPTIONS = [
  { value: 'BULK_TANKER', label: 'Bulk Tanker' },
  { value: 'IBC_TOTE_1000L', label: 'IBC Tote Tank (1000 L)' },
  { value: 'DRUM_209L', label: 'Drum (209 L)' },
  { value: 'PAIL_20L', label: 'Pail (20 L)' },
  { value: 'PAIL_18KG', label: 'Grease Pail (18 Kg)' },
];

export const CATEGORY_OPTIONS = [
  { value: 'ENGINE_OIL', label: 'Engine Oil' },
  { value: 'HYDRAULIC_OIL', label: 'Hydraulic Oil' },
  { value: 'TRANSMISSION_OIL', label: 'Transmission Oil' },
  { value: 'FINAL_DRIVE_OIL', label: 'Final Drive Oil' },
  { value: 'GEAR_OIL', label: 'Gear Oil' },
  { value: 'GREASE', label: 'Grease' },
  { value: 'COOLANT', label: 'Coolant' },
];

export const SHIFT_OPTIONS = [
  { value: 'SHIFT_1', label: 'Shift 1 (Day)' },
  { value: 'SHIFT_2', label: 'Shift 2 (Night)' },
];
