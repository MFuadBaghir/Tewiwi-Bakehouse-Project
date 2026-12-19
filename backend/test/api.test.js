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
