const rupiahFmt = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
export const rupiah = (n) => rupiahFmt.format(n ?? 0).replace(/\s/g, '');

const numFmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 });
export const num = (n) => numFmt.format(n ?? 0);

const utc = { timeZone: 'UTC' };
const parse = (iso) => new Date(`${iso}T00:00:00Z`);
export const formatDate = (iso) =>
  iso ? new Intl.DateTimeFormat('id-ID', { ...utc, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).format(parse(iso)) : '';
export const formatDateLong = (iso) =>
  iso ? new Intl.DateTimeFormat('id-ID', { ...utc, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(parse(iso)) : '';
export const formatDay = (iso) =>
  iso ? new Intl.DateTimeFormat('id-ID', { ...utc, weekday: 'short', day: 'numeric', month: 'short' }).format(parse(iso)) : '';
export const formatDateTime = (iso) =>
  iso ? new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '';

export function addDays(iso, n) {
  const d = parse(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const todayLocal = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD menurut zona waktu browser

export function monthBounds(iso) {
  const [y, m] = iso.split('-').map(Number);
  const pad = (v) => String(v).padStart(2, '0');
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}` };
}

export const STATUS_LABEL = {
  menunggu: 'Menunggu konfirmasi',
  terkonfirmasi: 'Terkonfirmasi',
  diproduksi: 'Diproduksi',
  dikirim: 'Dikirim',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
};

export const TRANSITIONS = {
  menunggu: ['terkonfirmasi', 'dibatalkan'],
  terkonfirmasi: ['diproduksi', 'dibatalkan'],
  diproduksi: ['dikirim', 'dibatalkan'],
  dikirim: ['selesai'],
  selesai: [],
  dibatalkan: [],
};

export const NEXT_ACTION_LABEL = {
  terkonfirmasi: 'Konfirmasi pesanan',
  diproduksi: 'Mulai produksi',
  dikirim: 'Tandai dikirim',
  selesai: 'Tandai selesai',
  dibatalkan: 'Batalkan pesanan',
};

export const EDITABLE = ['menunggu', 'terkonfirmasi'];

export const CHANNEL_LABEL = { tally: 'Tally', whatsapp: 'WhatsApp', lainnya: 'Lainnya' };

export const MOVEMENT_LABEL = { awal: 'Stok awal', masuk: 'Masuk (belanja)', keluar: 'Keluar', digunakan: 'Digunakan', terbuang: 'Terbuang' };

export const PREP_LABEL = {
  belum: 'Belum waktunya',
  hari_ini: 'Mulai siapkan hari ini',
  berjalan: 'Masa persiapan',
  lewat: 'Sudah lewat',
};

export const PAY_TYPE_LABEL = { bulanan: 'Bulanan', harian: 'Harian' };
export const rateText = (payType, rate) => `${rupiah(rate)} ${payType === 'harian' ? 'per hari' : 'per bulan'}`;

// Periode gaji berformat YYYY-MM.
export const currentPeriodLocal = () => todayLocal().slice(0, 7);
export const periodLabel = (period) =>
  period ? new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(`${period}-01T00:00:00Z`)) : '';
export function recentPeriods(count = 12, from = currentPeriodLocal()) {
  const [y, m] = from.split('-').map(Number);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
}

// Harga per satuan bahan bisa punya desimal (mis. Rp14,5 per gram), jadi ditampilkan sampai 2 angka di belakang koma.
const unitPriceFmt = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const unitPrice = (n) => (n == null ? '' : unitPriceFmt.format(n).replace(/\s/g, ''));

const pctFmt = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 });
export const pct = (n) => (n == null ? '-' : `${pctFmt.format(n)}%`);

export const COST_REASON_LABEL = {
  tanpa_resep: 'Resep belum diisi',
  bahan_tanpa_harga: 'Ada bahan tanpa harga',
};

// Bantuan membaca jumlah: 0,09 kg sama dengan 90 gram.
export function smallUnitHint(quantity, unit) {
  const q = Number(quantity);
  if (!(q > 0)) return '';
  const u = String(unit).toLowerCase();
  if (u === 'kg') return `${num(Math.round(q * 1000 * 10) / 10)} gram`;
  if (u === 'liter' || u === 'l') return `${num(Math.round(q * 1000 * 10) / 10)} ml`;
  return '';
}

// Biaya satu baris resep dalam rupiah utuh. Memakai bilangan bulat supaya pembulatan sama persis dengan database.
export function lineCost(quantity, unitCostValue) {
  if (unitCostValue == null || !(Number(quantity) > 0)) return null;
  return Math.round((Math.round(Number(quantity) * 10000) * Math.round(Number(unitCostValue) * 100)) / 1_000_000);
}
