import { config } from '../config.js';

let override = null;

// Dipakai pengujian agar tanggal "hari ini" bisa ditetapkan.
export function setToday(isoDate) {
  override = isoDate;
}

export function today() {
  if (override) return override;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isValidIsoDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function monthRange(isoDate) {
  const [y, m] = isoDate.split('-').map(Number);
  const from = `${y}-${String(m).padStart(2, '0')}-01`;
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const to = `${y}-${String(m).padStart(2, '0')}-${String(last).padStart(2, '0')}`;
  return { from, to };
}

// Produksi disiapkan paling lambat dua hari (H-2) sebelum tanggal kirim.
export const PREP_DAYS_BEFORE = 2;

export function prepInfo(deliveryDate, todayIso = today()) {
  const prepDate = addDays(deliveryDate, -PREP_DAYS_BEFORE);
  let status;
  if (deliveryDate < todayIso) status = 'lewat';
  else if (todayIso < prepDate) status = 'belum';
  else if (todayIso === prepDate) status = 'hari_ini';
  else status = 'berjalan';
  const daysUntilPrep = Math.round(
    (new Date(`${prepDate}T00:00:00Z`) - new Date(`${todayIso}T00:00:00Z`)) / 86400000,
  );
  return { prep_date: prepDate, prep_status: status, days_until_prep: daysUntilPrep };
}
