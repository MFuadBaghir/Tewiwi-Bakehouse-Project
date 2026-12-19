// Mengisi database dengan DATA CONTOH untuk demo: katalog dari menu Tewiwi,
// bahan, jadwal kirim, dan beberapa pesanan buatan. Bukan data asli Tewiwi.
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from './config.js';
import { createPool, makeDb } from './db.js';
import { migrate } from './migrate.js';
import { addDays, today } from './lib/clock.js';
import { createOrder, changeStatus } from './lib/orders.js';
import { generatePayroll } from './lib/payroll.js';

const SOFT = 'Soft sourdough: tahan kurang dari 24 jam di suhu ruang dan 3 hari di kulkas (sesuai keterangan form pemesanan).';

export const PRODUCTS = [
  ['Korean Garlic Creamcheese', 'Soft sourdough', 20000, SOFT],
  ['Blueberry Cheese Crumble', 'Soft sourdough', 23000, SOFT],
  ['Cranberry Walnut Creamcheese', 'Soft sourdough', 23000, SOFT],
  ['Dusty Choco Hazelnut', 'Soft sourdough', 23000, SOFT],
  ['Salt Bread Original', 'Salt bread', 18000, SOFT],
  ['Sei Cheese Salt Bread (Sei Sapi + Cheese)', 'Salt bread', 23000, SOFT],
  ['Shokupan Loaf (Roti Tawar)', 'Loaf', 25000, SOFT],
  ['Country Bread', 'Loaf', 38000, 'Country bread tahan 30 hari di freezer (sesuai keterangan form pemesanan).'],
  ['Espresso Fudgy Brownies (S, 10x5)', 'Brownies', 18000, 'Tahan lama, juga dijual lewat Shopee.'],
  ['Espresso Fudgy Brownies (L, 10x20)', 'Brownies', 62000, 'Tahan lama, juga dijual lewat Shopee.'],
  ['Paket Alit (Semua Varian)', 'Paket', 60000, null],
];

// [nama, satuan, batas minimum, stok awal]
const INGREDIENTS = [
  ['Starter sourdough (ragi alami)', 'kg', 2, 5],
  ['Tepung roti (bread flour)', 'kg', 10, 40],
  ['Gula pasir', 'kg', 3, 10],
  ['Garam', 'kg', 1, 5],
  ['Mentega', 'kg', 3, 12],
  ['Telur', 'butir', 60, 200],
  ['Susu cair', 'liter', 5, 20],
  ['Cream cheese', 'kg', 3, 6],
  ['Selai blueberry', 'kg', 1, 4],
  ['Cranberry kering', 'kg', 1, 3],
  ['Walnut', 'kg', 1, 3],
  ['Selai cokelat hazelnut', 'kg', 1, 4],
  ['Dark chocolate', 'kg', 2, 6],
  ['Bubuk espresso', 'kg', 0.5, 1.5],
  ['Bawang putih', 'kg', 0.5, 2],
  ['Daging sei sapi', 'kg', 1, 3],
];

// [nama bahan, jenis, jumlah, hari relatif terhadap hari ini, catatan]
const MOVEMENTS = [
  ['Tepung roti (bread flour)', 'digunakan', 12, -6, 'Produksi untuk jadwal Selasa'],
  ['Tepung roti (bread flour)', 'masuk', 25, -4, 'Belanja mingguan'],
  ['Tepung roti (bread flour)', 'digunakan', 9, -2, 'Produksi untuk jadwal Jumat'],
  ['Cream cheese', 'digunakan', 2.5, -3, null],
  ['Cream cheese', 'terbuang', 0.5, -1, 'Kemasan rusak'],
  ['Walnut', 'digunakan', 2.5, -2, null],
  ['Mentega', 'digunakan', 5, -3, null],
  ['Telur', 'digunakan', 70, -3, null],
  ['Telur', 'terbuang', 4, -2, 'Pecah saat pengiriman bahan'],
  ['Selai blueberry', 'digunakan', 1.2, -3, null],
  ['Dark chocolate', 'masuk', 3, -5, 'Belanja bahan brownies'],
  ['Susu cair', 'keluar', 2, -1, 'Dipinjam untuk keperluan lain'],
];

function nextDeliveryDates(fromIso, toIso) {
  // Selasa (2) dan Jumat (5), sesuai pola pengiriman saat ini.
  const out = [];
  for (let d = fromIso; d <= toIso; d = addDays(d, 1)) {
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow === 2 || dow === 5) out.push(d);
  }
  return out;
}

export async function seed(db, { reset = false } = {}) {
  await migrate(db);
  const {
    rows: [{ count }],
  } = await db.query('SELECT COUNT(*)::int AS count FROM products');
  if (count > 0 && !reset) {
    console.log('Database sudah berisi data. Jalankan "npm run seed -- --reset" untuk mengosongkan dan mengisi ulang.');
    return false;
  }
  if (reset) {
    await db.query(
      'TRUNCATE payroll_entries, employees, stock_movements, ingredients, order_items, orders, delivery_schedules, products, users RESTART IDENTITY CASCADE',
    );
  }

  const hash = await bcrypt.hash(config.seedPassword, 10);
  const {
    rows: [owner],
  } = await db.query(`INSERT INTO users (username, name, role, password_hash) VALUES ('owner', 'Owner Tewiwi', 'owner', $1) RETURNING id, username, name, role`, [hash]);
  await db.query(`INSERT INTO users (username, name, role, password_hash) VALUES ('admin', 'Admin Tewiwi', 'admin', $1)`, [hash]);

  const productIds = {};
  for (const [name, category, price, note] of PRODUCTS) {
    const {
      rows: [p],
    } = await db.query('INSERT INTO products (name, category, price, shelf_life_note) VALUES ($1, $2, $3, $4) RETURNING id', [name, category, price, note]);
    productIds[name] = p.id;
  }

  // Jadwal kirim: dua minggu ke belakang sampai lima minggu ke depan, ditambah satu jadwal di luar Selasa dan Jumat.
  const t = today();
  const dates = nextDeliveryDates(addDays(t, -14), addDays(t, 35));
  const scheduleIds = {};
  let firstUpcoming = true;
  for (const d of dates) {
    const capacity = d >= t && firstUpcoming ? 30 : 40;
    if (d >= t) firstUpcoming = false;
    const {
      rows: [s],
    } = await db.query('INSERT INTO delivery_schedules (delivery_date, capacity, label) VALUES ($1, $2, $3) RETURNING id', [d, capacity, null]);
    scheduleIds[d] = s.id;
  }
  const flexDate = addDays(t, 8);
  if (!scheduleIds[flexDate]) {
    const {
      rows: [s],
    } = await db.query(
      `INSERT INTO delivery_schedules (delivery_date, capacity, label, note) VALUES ($1, 25, 'Kirim fleksibel', 'Contoh jadwal di luar Selasa dan Jumat sesuai permintaan customer') RETURNING id`,
      [flexDate],
    );
    scheduleIds[flexDate] = s.id;
  }

  const upcoming = dates.filter((d) => d >= t);
  const past = dates.filter((d) => d < t);

  const advance = async (id, target) => {
    // Pesanan dibuat langsung "terkonfirmasi", jadi urutan lanjutannya dimulai dari "diproduksi".
    const chain = ['diproduksi', 'dikirim', 'selesai'];
    for (const step of chain) {
      await changeStatus(db, id, step);
      if (step === target) break;
    }
  };
  const make = async (dateIso, label, channel, items, status = 'menunggu', notes) => {
    const order = await createOrder(db, owner, {
      customer_label: label,
      channel,
      schedule_id: scheduleIds[dateIso],
      status: status === 'menunggu' ? 'menunggu' : 'terkonfirmasi',
      notes,
      items: items.map(([name, quantity]) => ({ product_id: productIds[name], quantity })),
    });
    if (!['menunggu', 'terkonfirmasi', 'dibatalkan'].includes(status)) await advance(order.id, status);
    if (status === 'dibatalkan') await changeStatus(db, order.id, 'dibatalkan');
    return order;
  };

  // Pesanan yang sudah selesai pada jadwal lampau.
  for (const [i, d] of past.slice(-3).entries()) {
    await make(d, `Pelanggan contoh ${i * 3 + 1}`, 'tally', [['Country Bread', 2], ['Shokupan Loaf (Roti Tawar)', 3]], 'selesai');
    await make(d, `Pelanggan contoh ${i * 3 + 2}`, 'whatsapp', [['Paket Alit (Semua Varian)', 2], ['Korean Garlic Creamcheese', 4]], 'selesai');
    await make(d, `Pelanggan contoh ${i * 3 + 3}`, 'tally', [['Dusty Choco Hazelnut', 6], ['Cranberry Walnut Creamcheese', 4]], 'selesai');
  }

  // Pesanan pada jadwal terdekat dan sesudahnya.
  const [d1, d2, d3] = upcoming;
  await make(d1, 'Pelanggan contoh 10', 'tally', [['Dusty Choco Hazelnut', 8], ['Blueberry Cheese Crumble', 6]], 'diproduksi');
  await make(d1, 'Pelanggan contoh 11', 'whatsapp', [['Country Bread', 3], ['Salt Bread Original', 5]], 'terkonfirmasi');
  await make(d1, 'Pelanggan contoh 12', 'tally', [['Espresso Fudgy Brownies (L, 10x20)', 2], ['Espresso Fudgy Brownies (S, 10x5)', 4]], 'terkonfirmasi');
  await make(d1, 'Pelanggan contoh 13', 'tally', [['Korean Garlic Creamcheese', 2]], 'dibatalkan');

  await make(d2, 'Pelanggan contoh 14', 'tally', [['Paket Alit (Semua Varian)', 3], ['Cranberry Walnut Creamcheese', 6]], 'terkonfirmasi');
  await make(d2, 'Pelanggan contoh 15', 'whatsapp', [['Sei Cheese Salt Bread (Sei Sapi + Cheese)', 6], ['Shokupan Loaf (Roti Tawar)', 2]], 'menunggu');
  await make(d3, 'Pelanggan contoh 16', 'tally', [['Blueberry Cheese Crumble', 10], ['Dusty Choco Hazelnut', 10]], 'menunggu', 'Pesanan besar untuk acara kantor (contoh)');

  // Bahan dan riwayat stok.
  const ingredientIds = {};
  for (const [name, unit, minStock, initial] of INGREDIENTS) {
    const {
      rows: [i],
    } = await db.query('INSERT INTO ingredients (name, unit, min_stock) VALUES ($1, $2, $3) RETURNING id', [name, unit, minStock]);
    ingredientIds[name] = i.id;
    await db.query(
      `INSERT INTO stock_movements (ingredient_id, movement_type, quantity, occurred_on, note, created_by)
       VALUES ($1, 'awal', $2, $3, 'Stok awal (data contoh)', $4)`,
      [i.id, initial, addDays(t, -10), owner.id],
    );
  }
  for (const [name, type, qty, dayOffset, note] of MOVEMENTS) {
    await db.query(
      `INSERT INTO stock_movements (ingredient_id, movement_type, quantity, occurred_on, note, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [ingredientIds[name], type, qty, addDays(t, dayOffset), note, owner.id],
    );
  }

  // Karyawan contoh (nama dan angka rekaan, bukan data Tewiwi). Slip bulan lalu sudah dibayar,
  // slip bulan ini belum dibuat supaya tombol "Buat slip gaji" bisa dicoba.
  const EMPLOYEES = [
    ['Karyawan contoh 1', 'Baker', 'bulanan', 2_800_000],
    ['Karyawan contoh 2', 'Packing dan pengiriman', 'harian', 90_000],
    ['Karyawan contoh 3', 'Admin pesanan', 'bulanan', 2_200_000],
  ];
  for (const [name, position, payType, rate] of EMPLOYEES) {
    await db.query('INSERT INTO employees (name, position, pay_type, pay_rate, joined_on) VALUES ($1, $2, $3, $4, $5)', [name, position, payType, rate, addDays(t, -200)]);
  }
  const lastMonthPeriod = addDays(`${t.slice(0, 7)}-01`, -1).slice(0, 7);
  await generatePayroll(db, lastMonthPeriod);
  await db.query(`UPDATE payroll_entries SET days_worked = 22 WHERE period = $1 AND pay_type = 'harian'`, [lastMonthPeriod]);
  await db.query(`UPDATE payroll_entries SET bonus = 150000, note = 'Komisi contoh' WHERE period = $1 AND position = 'Baker'`, [lastMonthPeriod]);
  await db.query(`UPDATE payroll_entries SET status = 'dibayar', paid_on = $2 WHERE period = $1`, [lastMonthPeriod, `${t.slice(0, 7)}-01`]);

  console.log(`Data contoh siap. Akun demo: owner dan admin, kata sandi "${config.seedPassword}".`);
  return true;
}

// Dijalankan langsung: npm run seed [-- --reset]
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const db = makeDb(createPool(config.databaseUrl));
  try {
    await seed(db, { reset: process.argv.includes('--reset') });
  } finally {
    await db.end();
  }
}
