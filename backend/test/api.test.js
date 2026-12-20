// Pengujian API dengan PostgreSQL sungguhan.
// Wajib mengisi TEST_DATABASE_URL (nama database harus mengandung "test"); isinya dikosongkan setiap kali dijalankan.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import { createPool, makeDb } from '../src/db.js';
import { migrate } from '../src/migrate.js';
import { createApp } from '../src/app.js';
import { setToday } from '../src/lib/clock.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(new URL(url).pathname)) {
  throw new Error('Set TEST_DATABASE_URL ke database khusus pengujian (nama database harus mengandung "test").');
}

const config = {
  jwtSecret: 'test-secret',
  jwtExpiresIn: '1h',
  corsOrigins: ['http://localhost:5173'],
  timezone: 'Asia/Jakarta',
};

let db;
let server;
let base;
let token;

async function api(method, path, body, { auth = true } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(auth && token ? { authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const mkProduct = async (name, price, extra = {}) => (await api('POST', '/api/products', { name, category: 'Uji', price, ...extra })).body.data;
const mkSchedule = async (delivery_date, capacity, extra = {}) =>
  (await api('POST', '/api/schedules', { delivery_date, capacity, ...extra })).body.data;
const mkOrder = (schedule_id, items, extra = {}) =>
  api('POST', '/api/orders', { customer_label: 'Pelanggan uji', channel: 'tally', schedule_id, items, ...extra });

before(async () => {
  db = makeDb(createPool(url));
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db);
  await db.query(`INSERT INTO users (username, name, role, password_hash) VALUES ('owner', 'Owner Uji', 'owner', $1)`, [
    await bcrypt.hash('rahasia-uji', 4),
  ]);
  setToday('2026-12-10');
  const app = createApp({ db, config });
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
  const login = await api('POST', '/api/auth/login', { username: 'owner', password: 'rahasia-uji' }, { auth: false });
  token = login.body.token;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await db.end();
});

describe('Autentikasi', () => {
  it('menolak permintaan tanpa token', async () => {
    const r = await api('GET', '/api/products', undefined, { auth: false });
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'UNAUTHORIZED');
  });

  it('menolak kata sandi salah dan menerima yang benar', async () => {
    const bad = await api('POST', '/api/auth/login', { username: 'owner', password: 'salah' }, { auth: false });
    assert.equal(bad.status, 401);
    assert.equal(bad.body.error.code, 'INVALID_CREDENTIALS');
    const ok = await api('POST', '/api/auth/login', { username: 'owner', password: 'rahasia-uji' }, { auth: false });
    assert.equal(ok.status, 200);
    const me = await api('GET', '/api/auth/me');
    assert.equal(me.body.user.username, 'owner');
  });
});

describe('Produk dan harga', () => {
  it('menambah, mengubah, menolak duplikat dan input salah', async () => {
    const p = await mkProduct('Produk Uji A', 12000);
    assert.equal(p.price, 12000);
    assert.equal(p.capacity_units, 1);
    const dup = await api('POST', '/api/products', { name: 'Produk Uji A', price: 1 });
    assert.equal(dup.status, 409);
    assert.equal((await api('POST', '/api/products', { name: 'X', price: -1 })).status, 400);
    assert.equal((await api('POST', '/api/products', { name: '', price: 100 })).status, 400);
    const upd = await api('PUT', `/api/products/${p.id}`, { price: 15000 });
    assert.equal(upd.body.data.price, 15000);
    const del = await api('DELETE', `/api/products/${p.id}`);
    assert.equal(del.status, 204);
  });

  it('produk yang sudah dipakai pesanan tidak bisa dihapus', async () => {
    const p = await mkProduct('Produk Uji B', 10000);
    const s = await mkSchedule('2027-01-05', 50);
    assert.equal((await mkOrder(s.id, [{ product_id: p.id, quantity: 1 }])).status, 201);
    const del = await api('DELETE', `/api/products/${p.id}`);
    assert.equal(del.status, 409);
    assert.equal(del.body.error.code, 'PRODUCT_IN_USE');
  });
});

describe('Pencatatan pesanan', () => {
  let country;
  let shokupan;
  let schedule;
  before(async () => {
    country = await mkProduct('Country Bread Uji', 38000);
    shokupan = await mkProduct('Shokupan Uji', 25000);
    schedule = await mkSchedule('2027-02-02', 100);
  });

  it('menyimpan pesanan dengan nilai Rp151.000 (2 x 38.000 + 3 x 25.000)', async () => {
    const r = await mkOrder(schedule.id, [
      { product_id: country.id, quantity: 2 },
      { product_id: shokupan.id, quantity: 3 },
    ]);
    assert.equal(r.status, 201);
    assert.equal(r.body.data.total_amount, 151000);
    assert.equal(r.body.data.status, 'menunggu');
    assert.equal(r.body.data.items.length, 2);
    assert.match(r.body.data.code, /^TW-\d{4}$/);
    const list = await api('GET', `/api/orders?schedule_id=${schedule.id}`);
    assert.ok(list.body.data.some((o) => o.id === r.body.data.id));
  });

  it('mengubah jumlah, menghitung ulang, lalu membatalkan', async () => {
    const created = (await mkOrder(schedule.id, [{ product_id: country.id, quantity: 2 }, { product_id: shokupan.id, quantity: 3 }])).body.data;
    const upd = await api('PUT', `/api/orders/${created.id}`, {
      items: [{ product_id: country.id, quantity: 3 }, { product_id: shokupan.id, quantity: 3 }],
      notes: 'Tanpa kantong plastik',
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.data.total_amount, 3 * 38000 + 3 * 25000);
    assert.equal(upd.body.data.notes, 'Tanpa kantong plastik');
    const cancel = await api('POST', `/api/orders/${created.id}/cancel`);
    assert.equal(cancel.body.data.status, 'dibatalkan');
    assert.ok(cancel.body.data.cancelled_at);
    const edit = await api('PUT', `/api/orders/${created.id}`, { notes: 'Terlambat' });
    assert.equal(edit.status, 409);
    assert.equal(edit.body.error.code, 'ORDER_LOCKED');
    const again = await api('PATCH', `/api/orders/${created.id}/status`, { status: 'terkonfirmasi' });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'INVALID_TRANSITION');
  });

  it('menolak input yang salah dengan pesan yang jelas', async () => {
    const bad = [
      { items: [] },
      { items: [{ product_id: country.id, quantity: 0 }] },
      { items: [{ product_id: country.id, quantity: -2 }] },
      { items: [{ product_id: country.id, quantity: 1.5 }] },
      { items: [{ product_id: country.id }] },
      { items: [{ quantity: 1 }] },
      { items: [{ product_id: country.id, quantity: 1 }], customer_label: '' },
      { items: [{ product_id: country.id, quantity: 1 }], channel: 'telepon' },
    ];
    for (const patch of bad) {
      const r = await api('POST', '/api/orders', { customer_label: 'Uji', channel: 'tally', schedule_id: schedule.id, items: [], ...patch });
      assert.equal(r.status, 400, JSON.stringify(patch));
      assert.equal(r.body.error.code, 'VALIDATION_ERROR');
      assert.ok(r.body.error.message.length > 3);
    }
    const noProduct = await mkOrder(schedule.id, [{ product_id: 999999, quantity: 1 }]);
    assert.equal(noProduct.status, 400);
    assert.equal(noProduct.body.error.code, 'PRODUCT_NOT_FOUND');
    const noSchedule = await mkOrder(999999, [{ product_id: country.id, quantity: 1 }]);
    assert.equal(noSchedule.status, 404);
  });

  it('produk nonaktif tidak dapat dipesan', async () => {
    const off = await mkProduct('Produk Nonaktif Uji', 5000, { is_active: false });
    const r = await mkOrder(schedule.id, [{ product_id: off.id, quantity: 1 }]);
    assert.equal(r.status, 400);
    assert.equal(r.body.error.code, 'PRODUCT_INACTIVE');
  });
});

describe('Kapasitas jadwal kirim', () => {
  let item;
  let full;
  let alt;
  before(async () => {
    item = await mkProduct('Roti Kapasitas Uji', 10000);
    full = await mkSchedule('2027-03-02', 20);
    alt = await mkSchedule('2027-03-05', 20);
  });

  it('menolak pesanan yang melebihi batas dan menampilkan jadwal alternatif', async () => {
    const first = await mkOrder(full.id, [{ product_id: item.id, quantity: 20 }]);
    assert.equal(first.status, 201);
    const over = await mkOrder(full.id, [{ product_id: item.id, quantity: 1 }]);
    assert.equal(over.status, 409);
    assert.equal(over.body.error.code, 'CAPACITY_EXCEEDED');
    assert.equal(over.body.error.details.remaining, 0);
    assert.equal(over.body.error.details.requested, 1);
    assert.ok(over.body.error.details.alternatives.some((a) => a.id === alt.id));
    assert.ok(!over.body.error.details.alternatives.some((a) => a.id === full.id));
  });

  it('pembatalan dan perubahan jumlah memperbarui sisa kapasitas', async () => {
    const s = await mkSchedule('2027-03-09', 20);
    const o1 = (await mkOrder(s.id, [{ product_id: item.id, quantity: 12 }])).body.data;
    const o2 = (await mkOrder(s.id, [{ product_id: item.id, quantity: 8 }])).body.data;
    let cur = (await api('GET', `/api/schedules/${s.id}`)).body.data;
    assert.equal(cur.used, 20);
    assert.equal(cur.remaining, 0);
    assert.equal((await mkOrder(s.id, [{ product_id: item.id, quantity: 1 }])).status, 409);

    // kurangi jumlah pesanan pertama dari 12 menjadi 10
    const edit = await api('PUT', `/api/orders/${o1.id}`, { items: [{ product_id: item.id, quantity: 10 }] });
    assert.equal(edit.status, 200);
    cur = (await api('GET', `/api/schedules/${s.id}`)).body.data;
    assert.equal(cur.remaining, 2);

    // menaikkan melebihi sisa ditolak
    const tooMuch = await api('PUT', `/api/orders/${o2.id}`, { items: [{ product_id: item.id, quantity: 11 }] });
    assert.equal(tooMuch.status, 409);
    assert.equal(tooMuch.body.error.code, 'CAPACITY_EXCEEDED');

    // batalkan pesanan kedua, kapasitas kembali
    await api('POST', `/api/orders/${o2.id}/cancel`);
    cur = (await api('GET', `/api/schedules/${s.id}`)).body.data;
    assert.equal(cur.used, 10);
    assert.equal((await mkOrder(s.id, [{ product_id: item.id, quantity: 10 }])).status, 201);
  });

  it('memindahkan pesanan ke jadwal lain memeriksa kapasitas jadwal tujuan', async () => {
    const a = await mkSchedule('2027-03-12', 20);
    const b = await mkSchedule('2027-03-16', 5);
    const o = (await mkOrder(a.id, [{ product_id: item.id, quantity: 6 }])).body.data;
    const blocked = await api('PUT', `/api/orders/${o.id}`, { schedule_id: b.id });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.error.code, 'CAPACITY_EXCEEDED');
    const c = await mkSchedule('2027-03-19', 10);
    const moved = await api('PUT', `/api/orders/${o.id}`, { schedule_id: c.id });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.data.schedule_id, c.id);
  });

  it('jadwal yang ditutup menolak pesanan baru dan kapasitas tidak boleh di bawah yang terpakai', async () => {
    const s = await mkSchedule('2027-03-23', 10);
    await mkOrder(s.id, [{ product_id: item.id, quantity: 7 }]);
    const low = await api('PUT', `/api/schedules/${s.id}`, { capacity: 5 });
    assert.equal(low.status, 409);
    assert.equal(low.body.error.code, 'CAPACITY_BELOW_USED');
    await api('PUT', `/api/schedules/${s.id}`, { is_open: false });
    const closed = await mkOrder(s.id, [{ product_id: item.id, quantity: 1 }]);
    assert.equal(closed.status, 409);
    assert.equal(closed.body.error.code, 'SCHEDULE_CLOSED');
    const del = await api('DELETE', `/api/schedules/${s.id}`);
    assert.equal(del.status, 409);
  });

  it('menghitung unit kapasitas per produk', async () => {
    const pack = await mkProduct('Paket Uji Kapasitas', 60000, { capacity_units: 5 });
    const s = await mkSchedule('2027-03-26', 12);
    assert.equal((await mkOrder(s.id, [{ product_id: pack.id, quantity: 2 }])).status, 201);
    const over = await mkOrder(s.id, [{ product_id: pack.id, quantity: 1 }]);
    assert.equal(over.status, 409);
    assert.equal(over.body.error.details.requested, 5);
    assert.equal(over.body.error.details.remaining, 2);
  });
});

describe('Rekap produksi per tanggal kirim', () => {
  let a;
  let b;
  let s;
  before(async () => {
    a = await mkProduct('Rekap Roti A', 20000);
    b = await mkProduct('Rekap Roti B', 30000);
    s = await mkSchedule('2027-04-13', 100);
    await mkOrder(s.id, [{ product_id: a.id, quantity: 4 }, { product_id: b.id, quantity: 1 }], { status: 'terkonfirmasi' });
    await mkOrder(s.id, [{ product_id: a.id, quantity: 6 }]);
    const cancelled = (await mkOrder(s.id, [{ product_id: a.id, quantity: 50 }, { product_id: b.id, quantity: 9 }])).body.data;
    await api('POST', `/api/orders/${cancelled.id}/cancel`);
  });

  it('menjumlahkan produk dari pesanan yang tidak dibatalkan', async () => {
    const r = await api('GET', '/api/production?date=2027-04-13');
    assert.equal(r.status, 200);
    const byName = Object.fromEntries(r.body.data.items.map((i) => [i.product_name, i]));
    assert.equal(byName['Rekap Roti A'].quantity, 10);
    assert.equal(byName['Rekap Roti A'].quantity_unconfirmed, 6);
    assert.equal(byName['Rekap Roti A'].order_count, 2);
    assert.equal(byName['Rekap Roti B'].quantity, 1);
    assert.equal(r.body.data.total_quantity, 11);
    assert.equal(r.body.data.orders.length, 2);
  });

  it('menandai persiapan H-2', async () => {
    setToday('2027-04-10');
    let r = await api('GET', '/api/production?date=2027-04-13');
    assert.equal(r.body.data.prep_date, '2027-04-11');
    assert.equal(r.body.data.prep_status, 'belum');
    setToday('2027-04-11');
    r = await api('GET', '/api/production?date=2027-04-13');
    assert.equal(r.body.data.prep_status, 'hari_ini');
    setToday('2027-04-12');
    r = await api('GET', '/api/production?date=2027-04-13');
    assert.equal(r.body.data.prep_status, 'berjalan');
    setToday('2027-04-14');
    r = await api('GET', '/api/production?date=2027-04-13');
    assert.equal(r.body.data.prep_status, 'lewat');
    setToday('2026-12-10');
  });

  it('tanggal tanpa jadwal mengembalikan rekap kosong dan tanggal salah ditolak', async () => {
    const empty = await api('GET', '/api/production?date=2030-01-01');
    assert.equal(empty.status, 200);
    assert.equal(empty.body.data.schedule, null);
    assert.deepEqual(empty.body.data.items, []);
    assert.equal((await api('GET', '/api/production?date=bukan-tanggal')).status, 400);
    assert.equal((await api('GET', '/api/production')).status, 400);
  });
});

describe('Stok bahan', () => {
  let ing;
  before(async () => {
    ing = (await api('POST', '/api/ingredients', { name: 'Tepung Uji', unit: 'kg', min_stock: 5, initial_stock: 10 })).body.data;
  });

  it('menghitung sisa stok dari riwayat tanpa pengurangan ganda', async () => {
    assert.equal(ing.stock, 10);
    const post = (movement_type, quantity) => api('POST', `/api/ingredients/${ing.id}/movements`, { movement_type, quantity });
    assert.equal((await post('masuk', 5)).body.data.stock, 15);
    assert.equal((await post('keluar', 2)).body.data.stock, 13);
    assert.equal((await post('digunakan', 3)).body.data.stock, 10);
    const last = await post('terbuang', 1.5);
    assert.equal(last.body.data.stock, 8.5);
    assert.equal(last.body.data.total_masuk, 5);
    assert.equal(last.body.data.total_keluar, 2);
    assert.equal(last.body.data.total_digunakan, 3);
    assert.equal(last.body.data.total_terbuang, 1.5);
    // membaca berulang tidak mengubah stok
    for (let i = 0; i < 3; i += 1) {
      const list = (await api('GET', '/api/ingredients')).body.data.find((x) => x.id === ing.id);
      assert.equal(list.stock, 8.5);
    }
    // dua pencatatan terpisah mengurangi tepat dua kali
    await post('digunakan', 2);
    const after2 = await post('digunakan', 2);
    assert.equal(after2.body.data.stock, 4.5);
    assert.equal(after2.body.data.is_low, true);
    const history = await api('GET', `/api/ingredients/${ing.id}/movements`);
    assert.equal(history.body.data.length, 1 + 4 + 2);
  });

  it('menolak jumlah kosong, nol, negatif, jenis salah, dan stok tidak cukup', async () => {
    const path = `/api/ingredients/${ing.id}/movements`;
    assert.equal((await api('POST', path, { movement_type: 'digunakan' })).status, 400);
    assert.equal((await api('POST', path, { movement_type: 'digunakan', quantity: 0 })).status, 400);
    assert.equal((await api('POST', path, { movement_type: 'digunakan', quantity: -1 })).status, 400);
    assert.equal((await api('POST', path, { movement_type: 'awal', quantity: 1 })).status, 400);
    const over = await api('POST', path, { movement_type: 'keluar', quantity: 1000 });
    assert.equal(over.status, 409);
    assert.equal(over.body.error.code, 'INSUFFICIENT_STOCK');
    const current = (await api('GET', '/api/ingredients')).body.data.find((x) => x.id === ing.id);
    assert.equal(current.stock, 4.5);
  });

  it('bahan yang punya riwayat tidak bisa dihapus tetapi bisa dinonaktifkan', async () => {
    assert.equal((await api('DELETE', `/api/ingredients/${ing.id}`)).status, 409);
    const off = await api('PUT', `/api/ingredients/${ing.id}`, { is_active: false });
    assert.equal(off.body.data.is_active, false);
  });
});

describe('Nilai pesanan dan estimasi omzet', () => {
  let bread;
  let loaf;
  before(async () => {
    bread = await mkProduct('Omzet Country Bread', 38000);
    loaf = await mkProduct('Omzet Shokupan', 25000);
  });

  it('hanya menjumlahkan pesanan terkonfirmasi yang tidak dibatalkan pada periode terpilih', async () => {
    const inRange = await mkSchedule('2027-05-11', 100);
    const outRange = await mkSchedule('2027-06-08', 100);

    const confirmed = (
      await mkOrder(inRange.id, [{ product_id: bread.id, quantity: 2 }, { product_id: loaf.id, quantity: 3 }], { status: 'terkonfirmasi' })
    ).body.data;
    assert.equal(confirmed.total_amount, 151000);
    const cancelled = (await mkOrder(inRange.id, [{ product_id: bread.id, quantity: 1 }], { status: 'terkonfirmasi' })).body.data;
    await api('POST', `/api/orders/${cancelled.id}/cancel`);
    await mkOrder(inRange.id, [{ product_id: loaf.id, quantity: 4 }]); // menunggu konfirmasi
    await mkOrder(outRange.id, [{ product_id: bread.id, quantity: 5 }], { status: 'terkonfirmasi' });

    const r = await api('GET', '/api/revenue?from=2027-05-01&to=2027-05-31');
    assert.equal(r.status, 200);
    assert.equal(r.body.data.estimated_revenue, 151000);
    assert.equal(r.body.data.order_count, 1);
    assert.equal(r.body.data.excluded.dibatalkan.count, 1);
    assert.equal(r.body.data.excluded.dibatalkan.value, 38000);
    assert.equal(r.body.data.excluded.menunggu.count, 1);
    assert.equal(r.body.data.excluded.menunggu.value, 100000);
    assert.match(r.body.data.definition, /bukan uang yang sudah diterima/);
    assert.equal(r.body.data.by_date.length, 1);

    // harga katalog berubah, pesanan lama tetap
    await api('PUT', `/api/products/${bread.id}`, { price: 50000 });
    const same = await api('GET', '/api/revenue?from=2027-05-01&to=2027-05-31');
    assert.equal(same.body.data.estimated_revenue, 151000);

    // jumlah diubah: dihitung ulang dengan harga yang tersimpan pada pesanan
    const upd = await api('PUT', `/api/orders/${confirmed.id}`, {
      items: [{ product_id: bread.id, quantity: 3 }, { product_id: loaf.id, quantity: 3 }],
    });
    assert.equal(upd.body.data.total_amount, 3 * 38000 + 3 * 25000);
    const changed = await api('GET', '/api/revenue?from=2027-05-01&to=2027-05-31');
    assert.equal(changed.body.data.estimated_revenue, 189000);

    // periode lain berdiri sendiri; pesanannya dibuat sebelum harga naik, jadi tetap memakai Rp38.000
    const other = await api('GET', '/api/revenue?from=2027-06-01&to=2027-06-30');
    assert.equal(other.body.data.estimated_revenue, 5 * 38000);

    // pesanan baru sesudah kenaikan harga memakai harga katalog yang baru
    const fresh = (await mkOrder(outRange.id, [{ product_id: bread.id, quantity: 1 }], { status: 'terkonfirmasi' })).body.data;
    assert.equal(fresh.total_amount, 50000);
  });

  it('menolak rentang tanggal yang terbalik atau tidak valid', async () => {
    assert.equal((await api('GET', '/api/revenue?from=2027-05-31&to=2027-05-01')).status, 400);
    assert.equal((await api('GET', '/api/revenue?from=kemarin')).status, 400);
  });
});

describe('Ringkasan dashboard', () => {
  it('mengembalikan ringkasan tanpa error', async () => {
    const r = await api('GET', '/api/dashboard');
    assert.equal(r.status, 200);
    assert.equal(r.body.data.today, '2026-12-10');
    assert.ok(Array.isArray(r.body.data.upcoming_schedules));
    assert.ok(Array.isArray(r.body.data.low_stock));
  });
});

describe('Karyawan dan penggajian', () => {
  let adminToken;
  const asToken = async (tok, method, path, body) => {
    const saved = token;
    token = tok;
    try {
      return await api(method, path, body);
    } finally {
      token = saved;
    }
  };
  const mkEmployee = async (body) => (await api('POST', '/api/employees', body)).body.data;
  const entryOf = async (period, name) => (await api('GET', `/api/payroll?period=${period}`)).body.data.entries.find((e) => e.employee_name === name);
  let rani;
  let dimas;
  let sinta;
  let eko;

  it('hanya owner yang boleh mengakses data karyawan dan gaji', async () => {
    await db.query(`INSERT INTO users (username, name, role, password_hash) VALUES ('admin', 'Admin Uji', 'admin', $1)`, [await bcrypt.hash('rahasia-admin', 4)]);
    const login = await api('POST', '/api/auth/login', { username: 'admin', password: 'rahasia-admin' }, { auth: false });
    adminToken = login.body.token;
    for (const [method, path, body] of [
      ['GET', '/api/employees'],
      ['POST', '/api/employees', { name: 'X', pay_type: 'bulanan', pay_rate: 1 }],
      ['GET', '/api/payroll?period=2026-11'],
      ['POST', '/api/payroll/generate', { period: '2026-11' }],
      ['POST', '/api/payroll/pay-all', { period: '2026-11' }],
    ]) {
      const r = await asToken(adminToken, method, path, body);
      assert.equal(r.status, 403, `${method} ${path}`);
      assert.equal(r.body.error.code, 'FORBIDDEN');
    }
    assert.equal((await api('GET', '/api/employees', undefined, { auth: false })).status, 401);
    assert.equal((await api('GET', '/api/employees')).status, 200);
    // admin tetap bisa memakai fitur lain
    assert.equal((await asToken(adminToken, 'GET', '/api/products')).status, 200);
  });

  it('mencatat karyawan dan menolak data tidak valid', async () => {
    rani = await mkEmployee({ name: 'Rani', position: 'Baker', pay_type: 'bulanan', pay_rate: 3_000_000, joined_on: '2026-01-05' });
    dimas = await mkEmployee({ name: 'Dimas', position: 'Packing', pay_type: 'harian', pay_rate: 100_000, joined_on: '2026-02-01' });
    sinta = await mkEmployee({ name: 'Sinta', pay_type: 'bulanan', pay_rate: 2_000_000, joined_on: '2026-12-20' });
    eko = await mkEmployee({ name: 'Eko', pay_type: 'harian', pay_rate: 90_000, joined_on: '2026-03-01', is_active: false });
    assert.equal(rani.payroll_count, 0);
    assert.equal(sinta.position, 'Staf');

    const bad = (body) => api('POST', '/api/employees', { name: 'Uji', pay_type: 'bulanan', pay_rate: 1000, ...body });
    assert.equal((await bad({ pay_rate: -1 })).status, 400);
    assert.equal((await bad({ pay_rate: 1.5 })).status, 400);
    assert.equal((await bad({ pay_type: 'mingguan' })).status, 400);
    assert.equal((await bad({ name: '   ' })).status, 400);
    assert.equal((await bad({ joined_on: '2026-05-10', ended_on: '2026-05-01' })).status, 400);
    const dup = await bad({ name: 'rani' });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'DUPLICATE');
  });

  it('membuat slip hanya untuk karyawan yang berhak dan tidak ganda', async () => {
    const first = await api('POST', '/api/payroll/generate', { period: '2026-11' });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.created, 2); // Rani dan Dimas. Sinta belum masuk, Eko nonaktif.
    const again = await api('POST', '/api/payroll/generate', { period: '2026-11' });
    assert.equal(again.status, 200);
    assert.equal(again.body.data.created, 0);
    assert.equal((await api('POST', '/api/payroll/generate', { period: '2027-01' })).status, 400);
    assert.equal((await api('POST', '/api/payroll/generate', { period: 'november' })).status, 400);
    const list = (await api('GET', '/api/payroll?period=2026-11')).body.data;
    assert.deepEqual(list.entries.map((e) => e.employee_name), ['Dimas', 'Rani']);
    assert.deepEqual(list.missing, []);
  });

  it('menghitung gaji bulanan dan harian dari komponennya', async () => {
    const r = await entryOf('2026-11', 'Rani');
    const d = await entryOf('2026-11', 'Dimas');
    assert.equal(r.net_amount, 3_000_000);
    assert.equal(d.net_amount, 0); // hari kerja belum diisi

    const upR = await api('PUT', `/api/payroll/${r.id}`, { allowance: 200_000, bonus: 150_000, deduction: 100_000, note: 'Komisi bulan ini' });
    assert.equal(upR.status, 200);
    assert.equal(upR.body.data.net_amount, 3_250_000);
    assert.equal(upR.body.data.note, 'Komisi bulan ini');
    const upD = await api('PUT', `/api/payroll/${d.id}`, { days_worked: 20 });
    assert.equal(upD.body.data.base_amount, 2_000_000);
    assert.equal(upD.body.data.net_amount, 2_000_000);
    // bagian yang tidak dikirim tidak berubah
    const keep = await api('PUT', `/api/payroll/${r.id}`, { bonus: 0 });
    assert.equal(keep.body.data.allowance, 200_000);
    assert.equal(keep.body.data.note, 'Komisi bulan ini');
    assert.equal(keep.body.data.net_amount, 3_100_000);

    assert.equal((await api('PUT', `/api/payroll/${d.id}`, { days_worked: 31 })).status, 400); // November hanya 30 hari
    assert.equal((await api('PUT', `/api/payroll/${d.id}`, { days_worked: -1 })).status, 400);
    assert.equal((await api('PUT', `/api/payroll/${r.id}`, { deduction: 9_000_000 })).status, 400);
    assert.equal((await entryOf('2026-11', 'Rani')).deduction, 100_000);
  });

  it('menyalin tarif ke slip sehingga perubahan tarif tidak mengubah slip lama', async () => {
    const res = await api('PUT', `/api/employees/${rani.id}`, { pay_rate: 3_500_000, ended_on: null });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.pay_rate, 3_500_000);
    assert.equal(res.body.data.name, 'Rani'); // field lain tetap
    assert.equal((await entryOf('2026-11', 'Rani')).pay_rate, 3_000_000);
    assert.equal((await api('PUT', `/api/employees/${rani.id}`, { joined_on: '2026-12-31', ended_on: '2026-12-01' })).status, 400);
    assert.equal((await api('PUT', '/api/employees/99999', { pay_rate: 1 })).status, 404);
  });

  it('alur pembayaran: tolak slip kosong, kunci setelah dibayar, buka kembali, bayar semua', async () => {
    // slip Dimas kosong dulu pada periode baru
    const gen = await api('POST', '/api/payroll/generate', { period: '2026-12' });
    assert.equal(gen.body.data.created, 3); // Rani, Dimas, Sinta (masuk 20 Des tetap berhak slip Desember)
    const decDimas = await entryOf('2026-12', 'Dimas');
    const empty = await api('POST', `/api/payroll/${decDimas.id}/pay`, {});
    assert.equal(empty.status, 409);
    assert.equal(empty.body.error.code, 'PAYROLL_INCOMPLETE');
    assert.equal((await entryOf('2026-12', 'Rani')).pay_rate, 3_500_000); // slip baru memakai tarif baru

    const r = await entryOf('2026-11', 'Rani');
    assert.equal((await api('POST', `/api/payroll/${r.id}/pay`, { paid_on: '2026-12-11' })).status, 400); // masa depan
    const paid = await api('POST', `/api/payroll/${r.id}/pay`, {});
    assert.equal(paid.status, 200);
    assert.equal(paid.body.data.status, 'dibayar');
    assert.equal(paid.body.data.paid_on, '2026-12-10');
    assert.equal((await api('POST', `/api/payroll/${r.id}/pay`, {})).body.error.code, 'ALREADY_PAID');
    const locked = await api('PUT', `/api/payroll/${r.id}`, { bonus: 1 });
    assert.equal(locked.status, 409);
    assert.equal(locked.body.error.code, 'PAYROLL_LOCKED');
    assert.equal((await api('DELETE', `/api/payroll/${r.id}`)).status, 409);

    const reopened = await api('POST', `/api/payroll/${r.id}/reopen`);
    assert.equal(reopened.body.data.status, 'draft');
    assert.equal(reopened.body.data.paid_on, null);
    assert.equal((await api('POST', `/api/payroll/${r.id}/reopen`)).body.error.code, 'NOT_PAID');
    assert.equal((await api('POST', '/api/payroll/99999/reopen')).status, 404);

    const all = await api('POST', '/api/payroll/pay-all', { period: '2026-11', paid_on: '2026-12-05' });
    assert.deepEqual(all.body.data, { period: '2026-11', paid: 2, skipped: 0 });
    const skip = await api('POST', '/api/payroll/pay-all', { period: '2026-12' });
    assert.equal(skip.body.data.paid, 2); // Rani dan Sinta. Dimas masih kosong.
    assert.equal(skip.body.data.skipped, 1);
  });

  it('merangkum periode dan membandingkan dengan estimasi omzet', async () => {
    const s = (await api('GET', '/api/payroll?period=2026-11')).body.data.summary;
    assert.equal(s.count, 2);
    assert.equal(s.paid_count, 2);
    assert.equal(s.draft_count, 0);
    assert.equal(s.total_net, 3_100_000 + 2_000_000);
    assert.equal(s.paid_total, s.total_net);
    assert.equal(s.unpaid_total, 0);
    const ratioOf = (net, revenue) => (revenue > 0 ? Math.round((net / revenue) * 1000) / 10 : null);
    const revenueNov = (await api('GET', '/api/revenue?from=2026-11-01&to=2026-11-30')).body.data.estimated_revenue;
    assert.equal(s.estimated_revenue, revenueNov);
    assert.equal(s.payroll_ratio, ratioOf(s.total_net, revenueNov));

    const dec = (await api('GET', '/api/payroll?period=2026-12')).body.data.summary;
    assert.equal(dec.draft_count, 1);
    assert.equal(dec.unpaid_total, 0);
    assert.equal(dec.total_net, 3_500_000 + 2_000_000);
    // Buat satu pesanan terkonfirmasi pada Desember agar perbandingan dengan omzet berisi angka.
    const product = await mkProduct('Roti uji gaji', 25_000);
    const schedule = await mkSchedule('2026-12-29', 50);
    const order = await mkOrder(schedule.id, [{ product_id: product.id, quantity: 4 }], { status: 'terkonfirmasi' });
    assert.equal(order.status, 201);
    const revenueDec = (await api('GET', '/api/revenue?from=2026-12-01&to=2026-12-31')).body.data.estimated_revenue;
    assert.equal(revenueDec, 100_000);
    const decWithRevenue = (await api('GET', '/api/payroll?period=2026-12')).body.data.summary;
    assert.equal(decWithRevenue.estimated_revenue, 100_000);
    assert.equal(decWithRevenue.payroll_ratio, ratioOf(dec.total_net, revenueDec));
    assert.notEqual(decWithRevenue.payroll_ratio, null);
  });

  it('menghapus slip draft dan karyawan tanpa riwayat, menolak yang sudah punya riwayat', async () => {
    const decDimas = await entryOf('2026-12', 'Dimas');
    assert.equal((await api('DELETE', `/api/payroll/${decDimas.id}`)).status, 204);
    assert.equal((await api('DELETE', `/api/payroll/${decDimas.id}`)).status, 404);
    // Dimas muncul lagi sebagai "belum dibuatkan slip"
    const missing = (await api('GET', '/api/payroll?period=2026-12')).body.data.missing;
    assert.deepEqual(missing.map((m) => m.name), ['Dimas']);

    const inUse = await api('DELETE', `/api/employees/${rani.id}`);
    assert.equal(inUse.status, 409);
    assert.equal(inUse.body.error.code, 'IN_USE');
    assert.equal((await api('DELETE', `/api/employees/${eko.id}`)).status, 204);
    assert.equal((await api('DELETE', `/api/employees/${eko.id}`)).status, 404);
    const active = (await api('GET', '/api/employees?active=true')).body.data;
    assert.deepEqual(active.map((e) => e.name), ['Dimas', 'Rani', 'Sinta']);
    assert.equal(active.find((e) => e.name === 'Rani').payroll_count, 2);
  });
});

// ---------------------------------------------------------------------------------------------
// Keterkaitan antar fitur: harga bahan, resep, pesanan, produksi, stok, omzet, gaji, dan dasbor.
// Semua angka di bawah dihitung tangan dari data uji, bukan disalin dari hasil API.
// ---------------------------------------------------------------------------------------------
describe('Harga bahan, resep, pesanan, dan gaji saling terhubung', () => {
  let adminToken2;
  let tepung;
  let mentega;
  let telur;
  let vanili;
  let k1;
  let k2;
  let k3;
  let s8;
  let o1;
  let o2;
  let o3;
  let o4;

  const asToken = async (tok, method, path, body) => {
    const saved = token;
    token = tok;
    try {
      return await api(method, path, body);
    } finally {
      token = saved;
    }
  };
  const mkIng = async (body) => (await api('POST', '/api/ingredients', body)).body.data;
  const buy = (id, body) => api('POST', `/api/ingredients/${id}/movements`, { movement_type: 'masuk', ...body });
  const ingredient = async (id) => (await api('GET', '/api/ingredients')).body.data.find((x) => x.id === id);
  const stockOf = async (id) => (await ingredient(id)).stock;
  const productRow = async (id) => (await api('GET', '/api/products')).body.data.find((p) => p.id === id);
  const setRecipe = (id, items) => api('PUT', `/api/products/${id}/recipe`, { items });
  const revenue = async (from, to) => (await api('GET', `/api/revenue?from=${from}&to=${to}`)).body.data;
  const recap = async (date) => (await api('GET', `/api/production?date=${date}`)).body.data;
  const need = (data, id) => data.needs.ingredients.find((i) => i.ingredient_id === id);
  const sum = (arr, key) => arr.reduce((s, x) => s + x[key], 0);

  before(async () => {
    await db.query(`INSERT INTO users (username, name, role, password_hash) VALUES ('admin2', 'Admin Dua', 'admin', $1)`, [await bcrypt.hash('rahasia-admin2', 4)]);
    adminToken2 = (await api('POST', '/api/auth/login', { username: 'admin2', password: 'rahasia-admin2' }, { auth: false })).body.token;
  });

  it('harga bahan diisi manual atau otomatis dari pembelian, dan input yang salah ditolak', async () => {
    tepung = await mkIng({ name: 'Tepung K', unit: 'kg', initial_stock: 2 });
    assert.equal(tepung.unit_cost, null);
    assert.equal(tepung.stock_value, null);
    const bought = await buy(tepung.id, { quantity: 10, total_cost: 140_000, occurred_on: '2026-12-10' });
    assert.equal(bought.status, 201);
    assert.equal(bought.body.data.unit_cost, 14_000);
    assert.equal(bought.body.data.stock, 12);
    assert.equal(bought.body.data.stock_value, 168_000);
    assert.equal(bought.body.data.last_purchase_on, '2026-12-10');

    mentega = await mkIng({ name: 'Mentega K', unit: 'kg', initial_stock: 1, unit_cost: 100_000 });
    assert.equal(mentega.unit_cost, 100_000);
    telur = await mkIng({ name: 'Telur K', unit: 'butir' });
    assert.equal((await buy(telur.id, { quantity: 30, total_cost: 75_000 })).body.data.unit_cost, 2_500);
    vanili = await mkIng({ name: 'Vanili K', unit: 'kg', initial_stock: 0.5 });
    assert.equal(vanili.unit_cost, null);

    const path = `/api/ingredients/${tepung.id}/movements`;
    const bad = (body) => api('POST', path, body);
    assert.equal((await bad({ movement_type: 'digunakan', quantity: 1, total_cost: 5000 })).status, 400, 'harga hanya untuk bahan masuk');
    assert.equal((await bad({ movement_type: 'masuk', quantity: 1, total_cost: 1000.5 })).status, 400);
    assert.equal((await bad({ movement_type: 'masuk', quantity: 1, total_cost: 0 })).status, 400);
    assert.equal((await bad({ movement_type: 'masuk', quantity: 1, total_cost: -5 })).status, 400);
    assert.equal((await bad({ movement_type: 'masuk', quantity: 1000, total_cost: 1 })).status, 400, 'harga per satuan di bawah Rp0,01');
    assert.equal((await api('POST', '/api/ingredients', { name: 'Bahan salah', unit: 'kg', unit_cost: -1 })).status, 400);
    assert.equal((await api('POST', '/api/ingredients', { name: 'Bahan salah', unit: 'kg', unit_cost: 1.234 })).status, 400);
    assert.equal(await stockOf(tepung.id), 12, 'penolakan tidak mengubah stok');
  });

  it('belanja bertanggal lama masuk ke riwayat tanpa menimpa harga terkini, dan koreksi mengikuti catatan belanja', async () => {
    const gula = await mkIng({ name: 'Gula K', unit: 'kg' });
    const path = `/api/ingredients/${gula.id}/movements`;
    await buy(gula.id, { quantity: 10, total_cost: 100_000, occurred_on: '2026-12-01' });
    const b = await buy(gula.id, { quantity: 10, total_cost: 120_000, occurred_on: '2026-12-05' });
    assert.equal(b.body.data.unit_cost, 12_000);
    const old = await buy(gula.id, { quantity: 10, total_cost: 90_000, occurred_on: '2026-11-20' });
    assert.equal(old.body.data.unit_cost, 12_000, 'struk lama tidak menimpa harga terkini');
    assert.equal(old.body.data.price_as_of, '2026-12-05');
    assert.equal(old.body.data.prev_unit_cost, 10_000);
    assert.equal(old.body.data.price_change_pct, 20);

    // Riwayat harga: terbaru dulu, dengan perubahan dibanding catatan sebelumnya.
    const prices = (await api('GET', `/api/ingredients/${gula.id}/prices`)).body.data;
    assert.deepEqual(prices.map((x) => [x.effective_on, x.unit_price, x.source, x.is_current, x.change_pct]), [
      ['2026-12-05', 12_000, 'belanja', true, 20],
      ['2026-12-01', 10_000, 'belanja', false, 11.1],
      ['2026-11-20', 9_000, 'belanja', false, null],
    ]);
    assert.equal(prices[0].quantity, 10);
    assert.equal(prices[0].total_cost, 120_000);
    assert.equal(prices.some((x) => x.deletable), false, 'harga dari belanja dikoreksi lewat catatan belanja');

    const history = (await api('GET', path)).body.data;
    const at = (d) => history.find((m) => m.occurred_on === d);
    assert.equal(at('2026-12-05').unit_cost, 12_000);
    assert.equal(at('2026-12-05').total_cost, 120_000);

    const fixed = await api('PATCH', `${path}/${at('2026-12-05').id}`, { total_cost: 130_000 });
    assert.equal(fixed.status, 200);
    assert.equal(fixed.body.data.unit_cost, 13_000);
    assert.equal(fixed.body.data.stock, 30, 'koreksi harga tidak mengubah jumlah stok');
    const cleared = await api('PATCH', `${path}/${at('2026-12-05').id}`, { total_cost: null });
    assert.equal(cleared.body.data.unit_cost, 10_000, 'titik harga 5 Des hilang, harga terkini kembali ke belanja 1 Des');

    await api('POST', path, { movement_type: 'keluar', quantity: 1 });
    const keluar = (await api('GET', path)).body.data.find((m) => m.movement_type === 'keluar');
    assert.equal((await api('PATCH', `${path}/${keluar.id}`, { total_cost: 1000 })).body.error.code, 'NOT_A_PURCHASE');
    assert.equal((await api('PATCH', `${path}/999999`, { total_cost: 1000 })).status, 404);
    assert.equal((await api('PATCH', `${path}/${at('2026-12-01').id}`, { total_cost: 0 })).status, 400);
  });

  it('catatan harga harian: satu per tanggal, yang dicatat terakhir berlaku, belanja ikut jadi titik harga, tanggal masa depan ditolak', async () => {
    const cabai = await mkIng({ name: 'Cabai K', unit: 'kg' });
    const prices = `/api/ingredients/${cabai.id}/prices`;
    const first = await api('POST', prices, { unit_price: 30_000, effective_on: '2026-12-08', note: 'Harga pasar pagi' });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.unit_cost, 30_000);
    assert.equal(first.body.data.price_source, 'manual');
    assert.equal(first.body.data.price_as_of, '2026-12-08');

    const second = await api('POST', prices, { unit_price: 32_000 }); // hari ini, 2026-12-10
    assert.equal(second.body.data.unit_cost, 32_000);
    assert.equal(second.body.data.prev_unit_cost, 30_000);
    assert.equal(second.body.data.price_change_pct, 6.7);

    // Mencatat ulang pada tanggal yang sama mengganti catatan, bukan menambah.
    assert.equal((await api('POST', prices, { unit_price: 31_000 })).body.data.unit_cost, 31_000);
    let list = (await api('GET', prices)).body.data;
    assert.equal(list.length, 2);
    assert.deepEqual(list.map((x) => [x.effective_on, x.unit_price, x.deletable]), [['2026-12-10', 31_000, true], ['2026-12-08', 30_000, true]]);
    assert.equal(list[1].note, 'Harga pasar pagi');

    // Belanja berharga pada tanggal yang sama yang dicatat belakangan menjadi harga yang berlaku.
    const bought = await buy(cabai.id, { quantity: 10, total_cost: 340_000 });
    assert.equal(bought.body.data.unit_cost, 34_000);
    assert.equal(bought.body.data.price_source, 'belanja');
    list = (await api('GET', prices)).body.data;
    assert.deepEqual(list.map((x) => [x.source, x.unit_price, x.is_current]), [['belanja', 34_000, true], ['manual', 31_000, false], ['manual', 30_000, false]]);

    // Menghapus catatan manual tidak menghapus harga dari belanja; harga belanja tidak bisa dihapus lewat sini.
    const manualToday = list.find((x) => x.source === 'manual' && x.effective_on === '2026-12-10');
    assert.equal((await api('DELETE', `${prices}/${manualToday.ref_id}`)).body.data.unit_cost, 34_000);
    assert.equal((await api('DELETE', `${prices}/${manualToday.ref_id}`)).status, 404);
    assert.equal((await api('DELETE', `${prices}/${list.find((x) => x.source === 'belanja').ref_id}`)).status, 404);
    assert.equal((await api('GET', prices)).body.data.length, 2);

    // Validasi.
    assert.equal((await api('POST', prices, { unit_price: 1000, effective_on: '2026-12-11' })).status, 400, 'tanggal masa depan');
    assert.equal((await buy(cabai.id, { quantity: 1, total_cost: 30_000, occurred_on: '2026-12-11' })).status, 400, 'belanja berharga bertanggal masa depan');
    assert.equal((await buy(cabai.id, { quantity: 1, occurred_on: '2026-12-11' })).status, 201, 'belanja tanpa harga boleh');
    assert.equal((await api('POST', prices, { unit_price: -1 })).status, 400);
    assert.equal((await api('POST', prices, { unit_price: 1.234 })).status, 400);
    assert.equal((await api('POST', prices, { unit_price: 'mahal' })).status, 400);
    assert.equal((await api('POST', prices, {})).status, 400);
    assert.equal((await api('POST', prices, { unit_price: 1000, effective_on: '2026-02-30' })).status, 400);
    assert.equal((await api('POST', '/api/ingredients/999999/prices', { unit_price: 1000 })).status, 404);
    assert.equal((await api('GET', '/api/ingredients/999999/prices')).status, 404);

    // Bahan yang hanya punya catatan harga: satuan terkunci, dan menghapus bahan ikut menghapus catatannya.
    const only = await mkIng({ name: 'Bahan K Harga Saja', unit: 'pak', unit_cost: 5_000 });
    assert.equal(only.price_source, 'manual');
    assert.equal((await api('PUT', `/api/ingredients/${only.id}`, { unit: 'kg' })).body.error.code, 'UNIT_LOCKED');
    assert.equal((await api('DELETE', `/api/ingredients/${only.id}`)).status, 204);
    const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM ingredient_prices WHERE ingredient_id = $1', [only.id]);
    assert.equal(rows[0].n, 0);
  });

  it('biaya bahan dan margin produk dihitung dari resep x harga bahan', async () => {
    k1 = await mkProduct('Roti K1', 20_000);
    k2 = await mkProduct('Roti K2', 30_000);
    k3 = await mkProduct('Roti K3', 25_000);
    assert.equal(k1.cost_reason, 'tanpa_resep');
    assert.equal(k1.margin, null);

    const r1 = await setRecipe(k1.id, [
      { ingredient_id: tepung.id, quantity: 0.2 },
      { ingredient_id: mentega.id, quantity: 0.05 },
      { ingredient_id: telur.id, quantity: 1 },
    ]);
    assert.equal(r1.status, 200);
    // 0,2 x 14.000 = 2.800; 0,05 x 100.000 = 5.000; 1 x 2.500 = 2.500
    assert.equal(r1.body.data.lines.reduce((s, l) => s + l.line_cost, 0), 10_300);
    const row = await productRow(k1.id);
    assert.equal(row.material_cost, 10_300);
    assert.equal(row.margin, 9_700);
    assert.equal(row.margin_pct, 48.5);
    assert.equal(row.cost_complete, true);
    assert.equal(row.recipe_count, 3);
    assert.equal((await ingredient(tepung.id)).recipe_count, 1);

    // Bahan tanpa harga membuat biaya produk ditandai belum lengkap, bukan dianggap gratis.
    assert.equal((await setRecipe(k3.id, [{ ingredient_id: tepung.id, quantity: 0.1 }, { ingredient_id: vanili.id, quantity: 0.01 }])).status, 200);
    const partial = await productRow(k3.id);
    assert.equal(partial.material_cost, 1_400);
    assert.equal(partial.cost_reason, 'bahan_tanpa_harga');
    assert.equal(partial.unpriced_count, 1);
    assert.equal(partial.cost_complete, false);
    assert.equal(partial.margin, null);
    assert.equal(partial.margin_pct, null);
  });

  it('resep menolak data salah dan bisa dikosongkan', async () => {
    const scratch = await mkProduct('Roti K Coba', 10_000);
    const dup = await setRecipe(scratch.id, [{ ingredient_id: tepung.id, quantity: 1 }, { ingredient_id: tepung.id, quantity: 2 }]);
    assert.equal(dup.status, 400);
    assert.equal((await setRecipe(scratch.id, [{ ingredient_id: tepung.id, quantity: 0 }])).status, 400);
    assert.equal((await setRecipe(scratch.id, [{ ingredient_id: tepung.id, quantity: -1 }])).status, 400);
    assert.equal((await setRecipe(scratch.id, [{ ingredient_id: tepung.id, quantity: 0.00001 }])).status, 400, 'maksimal 4 angka di belakang koma');
    assert.equal((await setRecipe(scratch.id, [{ ingredient_id: 999_999, quantity: 1 }])).body.error.code, 'INGREDIENT_NOT_FOUND');
    assert.equal((await api('PUT', `/api/products/${scratch.id}/recipe`, {})).status, 400);
    assert.equal((await setRecipe(999_999, [])).status, 404);

    const off = await mkIng({ name: 'Bahan K Mati', unit: 'kg' });
    await api('PUT', `/api/ingredients/${off.id}`, { is_active: false });
    assert.equal((await setRecipe(scratch.id, [{ ingredient_id: off.id, quantity: 1 }])).body.error.code, 'INGREDIENT_INACTIVE');

    assert.equal((await setRecipe(scratch.id, [{ ingredient_id: tepung.id, quantity: 0.0125 }])).status, 200);
    assert.equal((await productRow(scratch.id)).recipe_count, 1);
    assert.equal((await setRecipe(scratch.id, [])).status, 200);
    assert.equal((await productRow(scratch.id)).recipe_count, 0);
    assert.equal((await ingredient(tepung.id)).recipe_count, 2, 'tinggal dipakai K1 dan K3; produk coba sudah lepas');
  });

  it('pesanan mengalir ke omzet, biaya bahan, dan laba kotor; produk tanpa resep ditandai belum lengkap', async () => {
    s8 = await mkSchedule('2028-02-08', 200);
    const confirmed = { status: 'terkonfirmasi' };
    o1 = (await mkOrder(s8.id, [{ product_id: k1.id, quantity: 3 }, { product_id: k2.id, quantity: 2 }], confirmed)).body.data;
    o2 = (await mkOrder(s8.id, [{ product_id: k1.id, quantity: 1 }])).body.data; // menunggu
    o3 = (await mkOrder(s8.id, [{ product_id: k1.id, quantity: 4 }], confirmed)).body.data;
    assert.equal((await api('POST', `/api/orders/${o3.id}/cancel`)).status, 200);
    o4 = (await mkOrder(s8.id, [{ product_id: k3.id, quantity: 1 }], confirmed)).body.data;
    assert.equal(o1.total_amount, 120_000);

    const rev = await revenue('2028-02-01', '2028-02-29');
    assert.equal(rev.estimated_revenue, 145_000, 'hanya pesanan terkonfirmasi yang tidak dibatalkan');
    assert.equal(rev.material_cost, 3 * 10_300 + 1_400, 'K2 tanpa resep dihitung 0 tetapi ditandai');
    assert.equal(rev.gross_profit, 145_000 - 32_300);
    assert.equal(rev.cost_coverage.complete, false);
    assert.equal(rev.cost_coverage.uncosted_revenue, 85_000);
    assert.equal(rev.cost_coverage.uncosted_share_pct, 58.6);
    const reasons = Object.fromEntries(rev.cost_coverage.incomplete_products.map((p) => [p.product_name, p.reason]));
    assert.deepEqual(reasons, { 'Roti K2': 'tanpa_resep', 'Roti K3': 'bahan_tanpa_harga' });

    const p1 = rev.by_product.find((p) => p.product_name === 'Roti K1');
    assert.deepEqual([p1.quantity, p1.value, p1.material_cost, p1.gross_profit], [3, 60_000, 30_900, 29_100]);
    const ord1 = rev.orders.find((o) => o.id === o1.id);
    assert.deepEqual([ord1.total_amount, ord1.material_cost, ord1.cost_complete], [120_000, 30_900, false]);
    assert.equal(rev.orders.some((o) => o.id === o2.id || o.id === o3.id), false, 'menunggu dan dibatalkan tidak dihitung');
    // Setiap pemecahan harus menjumlah tepat ke total yang sama.
    assert.equal(sum(rev.orders, 'material_cost'), rev.material_cost);
    assert.equal(sum(rev.by_product, 'material_cost'), rev.material_cost);
    assert.equal(sum(rev.by_date, 'material_cost'), rev.material_cost);
    assert.equal(sum(rev.orders, 'total_amount'), rev.estimated_revenue);

    // Melengkapi resep dan harga membuat semuanya lengkap.
    assert.equal((await setRecipe(k2.id, [{ ingredient_id: tepung.id, quantity: 0.3 }])).status, 200);
    assert.equal((await api('POST', `/api/ingredients/${vanili.id}/prices`, { unit_price: 200_000 })).body.data.unit_cost, 200_000);
    const full = await revenue('2028-02-01', '2028-02-29');
    // K1 10.300 x 3 + K2 4.200 x 2 + K3 (1.400 + 2.000) x 1
    assert.equal(full.material_cost, 30_900 + 8_400 + 3_400);
    assert.equal(full.gross_profit, 145_000 - 42_700);
    assert.equal(full.gross_margin_pct, 70.6);
    assert.equal(full.cost_coverage.complete, true);
    assert.equal(full.cost_coverage.uncosted_revenue, 0);
    assert.deepEqual(full.cost_coverage.incomplete_products, []);
  });

  it('mengubah harga bahan langsung mengubah biaya di produk, omzet, dan rekap produksi, tanpa mengubah harga jual pesanan lama', async () => {
    // Catatan harga hari ini (sama tanggal dengan belanja 14.000, dicatat belakangan) menjadi harga yang berlaku.
    assert.equal((await api('POST', `/api/ingredients/${tepung.id}/prices`, { unit_price: 15_000 })).body.data.unit_cost, 15_000);
    assert.equal((await productRow(k1.id)).material_cost, 10_500);
    assert.equal((await productRow(k2.id)).material_cost, 4_500);
    assert.equal((await productRow(k3.id)).material_cost, 3_500);

    const rev = await revenue('2028-02-01', '2028-02-29');
    assert.equal(rev.estimated_revenue, 145_000, 'harga jual pesanan tidak ikut berubah');
    assert.equal(rev.material_cost, 3 * 10_500 + 2 * 4_500 + 3_500);
    assert.equal(rev.gross_profit, 145_000 - 44_000);

    const day = await recap('2028-02-08');
    // rekap produksi menghitung semua pesanan aktif (termasuk yang menunggu), tanpa yang dibatalkan: K1 x4, K2 x2, K3 x1
    assert.equal(day.needs.material_cost, 4 * 10_500 + 2 * 4_500 + 3_500);
    assert.equal(day.needs.cost_complete, true);
    assert.equal(day.items.find((i) => i.product_name === 'Roti K1').quantity, 4);
  });

  it('rekap produksi menghitung kebutuhan bahan dari resep dan membandingkannya dengan stok', async () => {
    const day = await recap('2028-02-08');
    // tepung 4 x 0,2 + 2 x 0,3 + 1 x 0,1 = 1,5; mentega 4 x 0,05 = 0,2; telur 4 x 1 = 4; vanili 1 x 0,01 = 0,01
    assert.equal(need(day, tepung.id).needed, 1.5);
    assert.equal(need(day, mentega.id).needed, 0.2);
    assert.equal(need(day, telur.id).needed, 4);
    assert.equal(need(day, vanili.id).needed, 0.01);
    assert.equal(need(day, tepung.id).stock, 12);
    assert.equal(need(day, tepung.id).enough, true);
    assert.equal(day.needs.has_pending_usage, true);
    assert.equal(need(day, tepung.id).recorded, 0);
  });

  it('mencatat pemakaian bahan ke stok tepat satu kali, hanya selisihnya bila pesanan bertambah', async () => {
    const first = await api('POST', '/api/production/consume', { date: '2028-02-08' });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.recorded.length, 4);
    assert.equal(await stockOf(tepung.id), 10.5);
    assert.equal(await stockOf(mentega.id), 0.8);
    assert.equal(await stockOf(telur.id), 26);
    assert.equal(await stockOf(vanili.id), 0.49);
    assert.equal(need(first.body.data.recap, tepung.id).recorded, 1.5);
    assert.equal(first.body.data.recap.needs.has_pending_usage, false);

    // ditekan lagi: tidak ada pengurangan ganda
    const again = await api('POST', '/api/production/consume', { date: '2028-02-08' });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'NOTHING_TO_RECORD');
    assert.equal(await stockOf(tepung.id), 10.5);
    assert.equal(await stockOf(telur.id), 26);

    const history = (await api('GET', `/api/ingredients/${tepung.id}/movements`)).body.data.find((m) => m.schedule_id === s8.id);
    assert.equal(history.movement_type, 'digunakan');
    assert.equal(history.schedule_date, '2028-02-08');

    // pesanan baru di tanggal yang sama: hanya tambahan yang dicatat (2 x K1 = tepung 0,4, mentega 0,1, telur 2)
    const o5 = (await mkOrder(s8.id, [{ product_id: k1.id, quantity: 2 }], { status: 'terkonfirmasi' })).body.data;
    const pending = await recap('2028-02-08');
    assert.equal(need(pending, tepung.id).needed, 1.9);
    assert.equal(need(pending, tepung.id).remaining_need, 0.4);
    assert.equal(need(pending, telur.id).remaining_need, 2);
    assert.equal((await api('POST', '/api/production/consume', { date: '2028-02-08' })).status, 201);
    assert.equal(await stockOf(tepung.id), 10.1);
    assert.equal(await stockOf(mentega.id), 0.7);
    assert.equal(await stockOf(telur.id), 24);

    // pesanan dibatalkan setelah dicatat: kebutuhan turun, selisih ditampilkan, stok tidak berubah diam-diam
    assert.equal((await api('POST', `/api/orders/${o5.id}/cancel`)).status, 200);
    const surplus = await recap('2028-02-08');
    assert.equal(need(surplus, tepung.id).needed, 1.5);
    assert.equal(need(surplus, tepung.id).surplus_recorded, 0.4);
    assert.equal(need(surplus, tepung.id).remaining_need, 0);
    assert.equal((await api('POST', '/api/production/consume', { date: '2028-02-08' })).body.error.code, 'NOTHING_TO_RECORD');
    assert.equal(await stockOf(tepung.id), 10.1);
  });

  it('menolak pencatatan pemakaian bila stok kurang, tanpa mengubah stok bahan lain', async () => {
    const s15 = await mkSchedule('2028-02-15', 100);
    const besar = await mkProduct('Roti K Besar', 50_000);
    const polos = await mkProduct('Roti K Polos', 10_000);
    await setRecipe(besar.id, [{ ingredient_id: tepung.id, quantity: 20 }, { ingredient_id: mentega.id, quantity: 0.01 }]);
    await mkOrder(s15.id, [{ product_id: besar.id, quantity: 1 }, { product_id: polos.id, quantity: 2 }], { status: 'terkonfirmasi' });

    const day = await recap('2028-02-15');
    assert.equal(need(day, tepung.id).enough, false);
    assert.equal(need(day, tepung.id).shortage, 9.9);
    assert.deepEqual(day.needs.incomplete_products.map((p) => [p.product_name, p.reason]), [['Roti K Polos', 'tanpa_resep']]);

    const res = await api('POST', '/api/production/consume', { date: '2028-02-15' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'INSUFFICIENT_STOCK');
    assert.equal(res.body.error.details.shortages[0].name, 'Tepung K');
    assert.equal(await stockOf(tepung.id), 10.1);
    assert.equal(await stockOf(mentega.id), 0.7, 'tidak ada pencatatan sebagian');

    assert.equal((await api('POST', '/api/production/consume', { date: '2030-01-01' })).status, 404);
    assert.equal((await api('POST', '/api/production/consume', { date: 'bukan-tanggal' })).status, 400);
  });

  it('total belanja bahan di omzet, daftar pembelian, dan dasbor memakai angka yang sama', async () => {
    await buy(telur.id, { quantity: 5, occurred_on: '2026-12-10' }); // pembelian tanpa harga
    const list = (await api('GET', '/api/ingredients/purchases?from=2026-12-01&to=2026-12-31')).body.data;
    assert.equal(list.total, sum(list.items.filter((i) => i.total_cost != null), 'total_cost'));
    assert.equal(list.count, list.items.length);
    assert.ok(list.without_price_count >= 1);
    assert.ok(list.items.some((i) => i.ingredient_name === 'Tepung K' && i.total_cost === 140_000 && i.unit_cost === 14_000));

    const rev = await revenue('2026-12-01', '2026-12-31');
    assert.deepEqual(rev.purchases, { total: list.total, count: list.count, without_price_count: list.without_price_count });
    const dash = (await api('GET', '/api/dashboard')).body.data;
    assert.equal(dash.month_revenue.purchases_total, list.total);
    assert.equal((await api('GET', '/api/ingredients/purchases?from=2026-12-31&to=2026-12-01')).status, 400);
  });

  it('dasbor, omzet, dan halaman penggajian menampilkan laba yang sama untuk bulan yang sama', async () => {
    const rev = await revenue('2026-12-01', '2026-12-31');
    const dash = (await api('GET', '/api/dashboard')).body.data.month_revenue;
    const pay = (await api('GET', '/api/payroll?period=2026-12')).body.data.summary;

    assert.equal(rev.gross_profit, rev.estimated_revenue - rev.material_cost);
    assert.equal(rev.net_profit, rev.gross_profit - rev.payroll.cost);
    assert.equal(rev.payroll.cost, pay.total_net, 'bulan penuh memakai total slip apa adanya (draft dan dibayar)');
    for (const key of ['estimated_revenue', 'material_cost', 'gross_profit', 'gross_margin_pct', 'net_profit', 'net_margin_pct']) {
      assert.equal(dash[key], rev[key], `dasbor.${key}`);
    }
    assert.equal(dash.payroll_cost, rev.payroll.cost);
    assert.deepEqual(dash.payroll_gaps, rev.payroll.gaps);
    for (const key of ['estimated_revenue', 'material_cost', 'gross_profit', 'net_profit', 'net_margin_pct']) {
      assert.equal(pay[key], rev[key], `penggajian.${key}`);
    }
  });

  it('gaji dihubungkan ke laba per bulan, dibagi per hari untuk rentang parsial, dan celah slip diberi tanda', async () => {
    // Pesanan Maret dibuat sebelum jam uji dimajukan.
    const s = await mkSchedule('2028-03-05', 100);
    await mkOrder(s.id, [{ product_id: k1.id, quantity: 2 }], { status: 'terkonfirmasi' });
    const worker = (await api('POST', '/api/employees', { name: 'Gaji K', position: 'Baker', pay_type: 'bulanan', pay_rate: 3_100_000, joined_on: '2028-01-01' })).body.data;
    assert.ok(worker.id);

    setToday('2028-03-20');
    try {
      const before = await revenue('2028-03-01', '2028-03-31');
      const gapMarch = before.payroll.gaps.find((g) => g.period === '2028-03');
      assert.ok(gapMarch.names.includes('Gaji K'));
      assert.equal(gapMarch.future, false);

      assert.equal((await api('POST', '/api/payroll/generate', { period: '2028-03' })).status, 201);
      const marchNet = (await api('GET', '/api/payroll?period=2028-03')).body.data.summary.total_net;
      assert.ok(marchNet >= 3_100_000);

      const full = await revenue('2028-03-01', '2028-03-31');
      assert.equal(full.payroll.gaps.some((g) => g.period === '2028-03'), false, 'celah hilang setelah slip dibuat');
      assert.equal(full.payroll.cost, marchNet);
      assert.equal(full.estimated_revenue, 40_000);
      assert.equal(full.material_cost, 2 * 10_500);
      assert.equal(full.gross_profit, 40_000 - 21_000);
      assert.equal(full.net_profit, 19_000 - marchNet);
      assert.equal((await api('GET', '/api/payroll?period=2028-03')).body.data.summary.net_profit, full.net_profit);

      // 10 hari dari 31 hari
      const tenDays = await revenue('2028-03-01', '2028-03-10');
      assert.equal(tenDays.payroll.cost, Math.round((marchNet * 10) / 31));

      // membayar slip tidak mengubah biaya (draft dan dibayar sama-sama dihitung)
      assert.equal((await api('POST', '/api/payroll/pay-all', { period: '2028-03', paid_on: '2028-03-20' })).status, 200);
      assert.equal((await revenue('2028-03-01', '2028-03-31')).payroll.cost, marchNet);

      // dua bulan: Februari belum punya slip sehingga ditandai, lalu dibagi per hari setelah dibuat
      const two = await revenue('2028-02-20', '2028-03-10');
      assert.ok(two.payroll.gaps.find((g) => g.period === '2028-02').names.includes('Gaji K'));
      assert.equal((await api('POST', '/api/payroll/generate', { period: '2028-02' })).status, 201);
      const febNet = (await api('GET', '/api/payroll?period=2028-02')).body.data.summary.total_net;
      const two2 = await revenue('2028-02-20', '2028-03-10');
      assert.deepEqual(two2.payroll.by_period.map((p) => [p.period, p.days, p.days_in_month]), [['2028-02', 10, 29], ['2028-03', 10, 31]]);
      assert.equal(two2.payroll.cost, Math.round((febNet * 10) / 29) + Math.round((marchNet * 10) / 31));
      assert.equal(two2.payroll.gaps.some((g) => g.period === '2028-02'), false);

      // bulan depan belum bisa dibuatkan slip: ditandai sebagai celah masa depan
      const next = await revenue('2028-03-01', '2028-04-30');
      assert.equal(next.payroll.gaps.find((g) => g.period === '2028-04').future, true);
      assert.equal((await api('POST', '/api/payroll/generate', { period: '2028-04' })).status, 400);
    } finally {
      setToday('2026-12-10');
    }
  });

  it('akun admin tidak menerima data gaji atau laba bersih, tetapi tetap bisa mengelola harga dan resep', async () => {
    const rev = await asToken(adminToken2, 'GET', '/api/revenue?from=2026-12-01&to=2026-12-31');
    assert.equal(rev.status, 200);
    assert.equal(typeof rev.body.data.material_cost, 'number');
    assert.equal(typeof rev.body.data.gross_profit, 'number');
    for (const key of ['payroll', 'net_profit', 'net_margin_pct']) assert.equal(key in rev.body.data, false, `admin tidak boleh menerima ${key}`);

    const dash = (await asToken(adminToken2, 'GET', '/api/dashboard')).body.data.month_revenue;
    assert.equal(typeof dash.gross_profit, 'number');
    for (const key of ['payroll_cost', 'net_profit', 'net_margin_pct', 'payroll_gaps']) assert.equal(key in dash, false, `admin tidak boleh menerima ${key}`);
    assert.equal(JSON.stringify(rev.body).includes('Gaji K'), false);

    assert.equal((await asToken(adminToken2, 'GET', '/api/payroll?period=2026-12')).status, 403);
    const purchase = await asToken(adminToken2, 'POST', `/api/ingredients/${telur.id}/movements`, { movement_type: 'masuk', quantity: 10, total_cost: 30_000 });
    assert.equal(purchase.status, 201);
    assert.equal(purchase.body.data.unit_cost, 3_000);
    assert.equal((await asToken(adminToken2, 'PUT', `/api/products/${k2.id}/recipe`, { items: [{ ingredient_id: tepung.id, quantity: 0.3 }] })).status, 200);
    // harga telur berubah: K1 = 2.800 + ... dihitung ulang dengan 1 x 3.000
    assert.equal((await productRow(k1.id)).material_cost, 3_000 + 5_000 + 3_000);
  });

  it('melindungi data yang saling terikat: satuan, penghapusan bahan dan produk, rentang waktu, kelengkapan biaya', async () => {
    const lock = await api('PUT', `/api/ingredients/${tepung.id}`, { unit: 'gram' });
    assert.equal(lock.status, 409);
    assert.equal(lock.body.error.code, 'UNIT_LOCKED');
    assert.equal((await api('PUT', `/api/ingredients/${tepung.id}`, { unit: 'kg', min_stock: 3 })).status, 200, 'satuan yang sama tidak dianggap perubahan');
    const fresh = await mkIng({ name: 'Bahan K Baru', unit: 'pak' });
    assert.equal((await api('PUT', `/api/ingredients/${fresh.id}`, { unit: 'kg' })).body.data.unit, 'kg', 'bahan kosong boleh ganti satuan');

    const inUse = await api('DELETE', `/api/ingredients/${tepung.id}`);
    assert.equal(inUse.status, 409);
    assert.match(inUse.body.error.message, /Roti K1/);

    const temp = await mkProduct('Roti K Hapus', 5_000);
    await setRecipe(temp.id, [{ ingredient_id: fresh.id, quantity: 1 }]);
    assert.equal((await api('DELETE', `/api/ingredients/${fresh.id}`)).status, 409);
    assert.equal((await api('DELETE', `/api/products/${temp.id}`)).status, 204);
    assert.equal((await ingredient(fresh.id)).recipe_count, 0, 'resep ikut terhapus bersama produk');
    assert.equal((await api('DELETE', `/api/ingredients/${fresh.id}`)).status, 204);
    assert.equal((await api('DELETE', `/api/products/${k1.id}`)).body.error.code, 'PRODUCT_IN_USE');

    assert.equal((await api('GET', '/api/revenue?from=2020-01-01&to=2026-12-31')).status, 400, 'rentang lebih dari 36 bulan ditolak');
    assert.equal((await api('GET', '/api/revenue?from=2024-01-01&to=2026-12-31')).status, 200);

    const gaps = (await api('GET', '/api/dashboard')).body.data.cost_gaps;
    const products = (await api('GET', '/api/products')).body.data;
    const ingredients = (await api('GET', '/api/ingredients')).body.data;
    assert.equal(gaps.products_without_recipe, products.filter((p) => p.is_active && p.recipe_count === 0).length);
    assert.equal(gaps.unpriced_ingredients, ingredients.filter((i) => i.is_active && i.unit_cost == null && i.recipe_count > 0).length);
    assert.ok(gaps.products_without_recipe >= 1);
  });

  it('biaya pesanan mengikuti harga bahan pada tanggal kirim, bukan harga terbaru', async () => {
    const cokelat = await mkIng({ name: 'Cokelat T', unit: 'kg' });
    const roti = await mkProduct('Roti T', 50_000);
    assert.equal((await setRecipe(roti.id, [{ ingredient_id: cokelat.id, quantity: 0.1 }])).status, 200);
    const confirmed = { status: 'terkonfirmasi' };
    // Pesanan dibuat dulu selagi jam uji masih 2026-12-10, lalu jam dimajukan agar catatan harga boleh bertanggal Mei 2028.
    for (const [date, qty] of [['2028-04-05', 2], ['2028-05-02', 4], ['2028-05-16', 4], ['2028-05-30', 4]]) {
      const sch = await mkSchedule(date, 100);
      assert.equal((await mkOrder(sch.id, [{ product_id: roti.id, quantity: qty }], confirmed)).status, 201);
    }
    const prices = `/api/ingredients/${cokelat.id}/prices`;
    const dates = (rev) => rev.by_date.map((d) => [d.date, d.material_cost]);

    setToday('2028-06-30');
    try {
      assert.equal((await api('POST', prices, { unit_price: 100_000, effective_on: '2028-04-20' })).status, 201);
      assert.equal((await buy(cokelat.id, { quantity: 4, total_cost: 440_000, occurred_on: '2028-05-10' })).status, 201);
      assert.equal((await api('POST', prices, { unit_price: 120_000, effective_on: '2028-05-25' })).status, 201);

      // Resep 0,1 kg per roti. Harga yang berlaku: 5 Apr (belum ada, dipakai harga paling awal) 100.000, 2 Mei 100.000, 16 Mei 110.000, 30 Mei 120.000.
      let rev = await revenue('2028-04-01', '2028-06-30');
      assert.deepEqual(dates(rev), [['2028-04-05', 20_000], ['2028-05-02', 40_000], ['2028-05-16', 44_000], ['2028-05-30', 48_000]]);
      assert.equal(rev.estimated_revenue, 14 * 50_000);
      assert.equal(rev.material_cost, 152_000);
      assert.equal(rev.gross_profit, 700_000 - 152_000);
      assert.equal(rev.cost_coverage.complete, true);
      assert.equal(sum(rev.orders, 'material_cost'), rev.material_cost);
      assert.equal(sum(rev.by_product, 'material_cost'), rev.material_cost);
      assert.equal(sum(rev.by_date, 'material_cost'), rev.material_cost);

      // Rentang yang hanya memuat dua tanggal pertama tidak terpengaruh harga yang naik sesudahnya.
      const early = await revenue('2028-05-01', '2028-05-15');
      assert.equal(early.material_cost, 40_000);
      assert.equal(early.estimated_revenue, 200_000);

      // Harga terkini ada di bahan dan daftar produk, tetapi tidak dipakai untuk pesanan yang tanggalnya lebih awal.
      const current = await ingredient(cokelat.id);
      assert.deepEqual([current.unit_cost, current.prev_unit_cost, current.price_change_pct, current.price_as_of, current.price_source], [120_000, 110_000, 9.1, '2028-05-25', 'manual']);
      assert.equal((await productRow(roti.id)).material_cost, 12_000);
      assert.equal((await productRow(roti.id)).margin, 38_000);

      // Rekap produksi satu tanggal memakai harga pada tanggal kirim jadwal itu.
      const dayB = await recap('2028-05-16');
      assert.equal(dayB.needs.material_cost, 44_000);
      assert.equal(need(dayB, cokelat.id).unit_cost, 110_000);
      assert.equal((await recap('2028-05-02')).needs.material_cost, 40_000);
      assert.equal((await recap('2028-04-05')).needs.material_cost, 20_000);

      // Belanja susulan bertanggal 1 Mei (90.000 per kg) hanya mengubah pesanan sesudah tanggal itu dan sebelum belanja berikutnya.
      assert.equal((await buy(cokelat.id, { quantity: 2, total_cost: 180_000, occurred_on: '2028-05-01' })).status, 201);
      rev = await revenue('2028-04-01', '2028-06-30');
      assert.deepEqual(dates(rev), [['2028-04-05', 20_000], ['2028-05-02', 36_000], ['2028-05-16', 44_000], ['2028-05-30', 48_000]]);
      assert.equal((await ingredient(cokelat.id)).unit_cost, 120_000, 'belanja susulan tidak mengubah harga terkini');

      // Menghapus catatan 20 April: pesanan 5 April kini memakai harga paling awal yang tersisa (90.000).
      const entry = (await api('GET', prices)).body.data.find((x) => x.effective_on === '2028-04-20');
      assert.equal((await api('DELETE', `${prices}/${entry.ref_id}`)).status, 200);
      rev = await revenue('2028-04-01', '2028-06-30');
      assert.deepEqual(dates(rev), [['2028-04-05', 18_000], ['2028-05-02', 36_000], ['2028-05-16', 44_000], ['2028-05-30', 48_000]]);
      assert.equal(rev.material_cost, 146_000);
      assert.equal(sum(rev.orders, 'material_cost'), rev.material_cost);
    } finally {
      setToday('2026-12-10');
    }
  });

  it('migrasi dari versi lama memindahkan harga tunggal ke riwayat dan menghapus kolom lama, aman diulang', async () => {
    const lama1 = await mkIng({ name: 'Lama 1', unit: 'kg' });
    const lama2 = await mkIng({ name: 'Lama 2', unit: 'kg' });
    const lama3 = await mkIng({ name: 'Lama 3', unit: 'kg' });
    await buy(lama2.id, { quantity: 10, total_cost: 200_000, occurred_on: '2026-01-05' });
    await buy(lama3.id, { quantity: 10, total_cost: 200_000, occurred_on: '2026-01-05' });
    // Meniru basis data versi lama: satu kolom harga per bahan.
    await db.query('ALTER TABLE ingredients ADD COLUMN unit_cost NUMERIC(14, 2)');
    await db.query('UPDATE ingredients SET unit_cost = 5000 WHERE id = $1', [lama1.id]); // belum punya riwayat
    await db.query('UPDATE ingredients SET unit_cost = 20000 WHERE id = $1', [lama2.id]); // sama dengan harga belanja
    await db.query('UPDATE ingredients SET unit_cost = 25000 WHERE id = $1', [lama3.id]); // beda dari harga belanja (diubah manual)

    await migrate(db);
    await migrate(db);
    const { rows } = await db.query(`SELECT 1 FROM information_schema.columns WHERE table_name = 'ingredients' AND column_name = 'unit_cost'`);
    assert.equal(rows.length, 0, 'kolom lama dihapus');

    const l1 = await ingredient(lama1.id);
    assert.deepEqual([l1.unit_cost, l1.price_source], [5_000, 'manual']);
    assert.equal((await api('GET', `/api/ingredients/${lama1.id}/prices`)).body.data[0].note, 'Dipindahkan dari harga lama');
    const l2 = (await api('GET', `/api/ingredients/${lama2.id}/prices`)).body.data;
    assert.deepEqual(l2.map((x) => [x.source, x.unit_price]), [['belanja', 20_000]], 'harga yang sudah ada di riwayat tidak digandakan');
    const l3 = (await api('GET', `/api/ingredients/${lama3.id}/prices`)).body.data;
    assert.deepEqual(l3.map((x) => [x.source, x.unit_price]), [['manual', 25_000], ['belanja', 20_000]]);
    assert.equal((await ingredient(lama3.id)).unit_cost, 25_000);
  });
});

describe('Paket produk (isi paket)', () => {
  const mkIng = async (body) => (await api('POST', '/api/ingredients', body)).body.data;
  const setRecipe = (id, items) => api('PUT', `/api/products/${id}/recipe`, { items });
  const setPack = (id, items) => api('PUT', `/api/products/${id}/components`, { items });
  const productRow = async (id) => (await api('GET', '/api/products')).body.data.find((p) => p.id === id);
  const lineOf = (id, q) => ({ component_id: id, quantity: q });
  let tepung;
  let gula;
  let a;
  let b;
  let paket;

  it('biaya dan resep paket disusun dari resep produk isinya', async () => {
    tepung = await mkIng({ name: 'Tepung Paket', unit: 'kg', initial_stock: 50, unit_cost: 10_000 });
    gula = await mkIng({ name: 'Gula Paket', unit: 'kg', initial_stock: 50, unit_cost: 20_000 });
    a = await mkProduct('Roti Isi A', 20_000);
    b = await mkProduct('Roti Isi B', 25_000);
    paket = await mkProduct('Paket Uji', 50_000, { category: 'Paket' });
    assert.equal(paket.is_package, false);
    assert.equal(paket.cost_reason, 'tanpa_resep');

    // Produk isi harus punya resep dulu, supaya biaya paket tidak diam-diam kurang.
    const early = await setPack(paket.id, [lineOf(a.id, 1)]);
    assert.equal(early.status, 400);
    assert.equal(early.body.error.code, 'RECIPE_MISSING');

    assert.equal((await setRecipe(a.id, [{ ingredient_id: tepung.id, quantity: 0.1 }])).status, 200); // 1.000
    assert.equal((await setRecipe(b.id, [{ ingredient_id: tepung.id, quantity: 0.2 }, { ingredient_id: gula.id, quantity: 0.05 }])).status, 200); // 2.000 + 1.000

    const saved = await setPack(paket.id, [lineOf(a.id, 1), lineOf(b.id, 0.5)]);
    assert.equal(saved.status, 200);
    assert.equal(saved.body.data.lines.length, 2);
    // tepung 0,1 + 0,5 x 0,2 = 0,2 kg (2.000); gula 0,5 x 0,05 = 0,025 kg (500)
    const row = await productRow(paket.id);
    assert.equal(row.is_package, true);
    assert.equal(row.component_count, 2);
    assert.equal(row.recipe_count, 2);
    assert.equal(row.material_cost, 2_500);
    assert.equal(row.cost_complete, true);
    assert.equal(row.margin, 47_500);

    // Resep produk isi berubah, biaya paket ikut berubah (tepung B jadi 0,4: 0,1 + 0,2 = 0,3 kg).
    assert.equal((await setRecipe(b.id, [{ ingredient_id: tepung.id, quantity: 0.4 }, { ingredient_id: gula.id, quantity: 0.05 }])).status, 200);
    assert.equal((await productRow(paket.id)).material_cost, 3_500);
  });

  it('menolak isi paket yang salah dan menjaga resep paket tetap otomatis', async () => {
    assert.equal((await setPack(paket.id, [lineOf(paket.id, 1)])).status, 400, 'tidak boleh berisi dirinya sendiri');
    assert.equal((await setPack(paket.id, [lineOf(a.id, 1), lineOf(a.id, 2)])).status, 400, 'produk isi tidak boleh ganda');
    assert.equal((await setPack(paket.id, [lineOf(a.id, 0)])).status, 400);
    assert.equal((await setPack(paket.id, [lineOf(a.id, 0.00001)])).status, 400, 'maksimal 4 angka di belakang koma');
    assert.equal((await setPack(paket.id, [lineOf(999_999, 1)])).body.error.code, 'PRODUCT_NOT_FOUND');
    assert.equal((await api('PUT', `/api/products/${paket.id}/components`, {})).status, 400);
    assert.equal((await setPack(999_999, [])).status, 404);
    assert.equal((await api('GET', '/api/products/999999/components')).status, 404);

    const paket2 = await mkProduct('Paket Uji 2', 40_000, { category: 'Paket' });
    assert.equal((await setPack(paket2.id, [lineOf(paket.id, 1)])).status, 400, 'paket tidak bisa jadi isi paket lain');
    assert.equal((await setPack(a.id, [lineOf(b.id, 1)])).body.error.code, 'PRODUCT_IN_PACKAGE', 'produk isi tidak bisa dijadikan paket');

    const noRecipe = await mkProduct('Roti Isi Tanpa Resep', 10_000);
    assert.equal((await setPack(paket.id, [lineOf(noRecipe.id, 1)])).body.error.code, 'RECIPE_MISSING');
    assert.equal((await productRow(paket.id)).material_cost, 3_500, 'isi paket lama tidak berubah bila simpan gagal');

    // Resep paket tidak diketik manual; resep produk isi tidak boleh dikosongkan; produk isi tidak boleh dihapus.
    assert.equal((await setRecipe(paket.id, [{ ingredient_id: tepung.id, quantity: 1 }])).body.error.code, 'PACKAGE_RECIPE_AUTO');
    assert.equal((await setRecipe(b.id, [])).body.error.code, 'PRODUCT_IN_PACKAGE');
    const del = await api('DELETE', `/api/products/${b.id}`);
    assert.equal(del.status, 409);
    assert.equal(del.body.error.code, 'PRODUCT_IN_PACKAGE');

    // Mengosongkan isi pada produk biasa tidak menghapus resepnya sendiri.
    const solo = await mkProduct('Roti Isi Solo', 15_000);
    await setRecipe(solo.id, [{ ingredient_id: tepung.id, quantity: 0.3 }]);
    assert.equal((await setPack(solo.id, [])).status, 200);
    assert.equal((await productRow(solo.id)).recipe_count, 1);
  });

  it('pesanan paket mengalir ke omzet, biaya bahan, dan kebutuhan bahan tanpa peringatan resep kosong', async () => {
    const s = await mkSchedule('2029-05-15', 100);
    const order = await mkOrder(s.id, [{ product_id: paket.id, quantity: 2 }], { status: 'terkonfirmasi' });
    assert.equal(order.status, 201);

    const rev = (await api('GET', '/api/revenue?from=2029-05-15&to=2029-05-15')).body.data;
    assert.equal(rev.estimated_revenue, 100_000);
    assert.equal(rev.material_cost, 7_000);
    assert.equal(rev.cost_coverage.complete, true);
    assert.deepEqual(rev.cost_coverage.incomplete_products, []);

    const recap = (await api('GET', '/api/production?date=2029-05-15')).body.data;
    const need = (id) => recap.needs.ingredients.find((i) => i.ingredient_id === id);
    assert.equal(need(tepung.id).needed, 0.6);
    assert.equal(need(gula.id).needed, 0.05);
    assert.deepEqual(recap.needs.incomplete_products, []);
  });

  it('mengosongkan isi paket mengembalikan produk menjadi non-paket dan menghapus paket ikut menghapus isinya', async () => {
    const temp = await mkProduct('Paket Sementara', 30_000, { category: 'Paket' });
    assert.equal((await setPack(temp.id, [lineOf(a.id, 2)])).status, 200);
    assert.equal((await productRow(temp.id)).recipe_count, 1);
    assert.equal((await setPack(temp.id, [])).status, 200);
    const cleared = await productRow(temp.id);
    assert.equal(cleared.is_package, false);
    assert.equal(cleared.recipe_count, 0);

    assert.equal((await setPack(temp.id, [lineOf(a.id, 1)])).status, 200);
    assert.equal((await api('DELETE', `/api/products/${temp.id}`)).status, 204);
    const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM product_components WHERE package_id = $1', [temp.id]);
    assert.equal(rows[0].n, 0);
  });
});

describe('Pool database', () => {
  it('punya penangan galat untuk koneksi menganggur agar proses tidak berhenti saat database hosting memutus koneksi', async () => {
    const pool = createPool('postgres://u:p@127.0.0.1:1/x');
    assert.ok(pool.listenerCount('error') >= 1);
    // Galat pada koneksi menganggur tidak boleh melempar.
    assert.doesNotThrow(() => pool.emit('error', new Error('terminating connection due to administrator command')));
    await pool.end();
  });
});
