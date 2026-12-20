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
import { rebuildPackageRecipe } from './lib/packages.js';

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

// [nama, satuan, batas minimum, stok awal, harga awal per satuan (rupiah, angka contoh, dicatat 14 hari lalu)]
const INGREDIENTS = [
  ['Starter sourdough (ragi alami)', 'kg', 2, 5, 20000],
  ['Tepung roti (bread flour)', 'kg', 10, 40, 14000],
  ['Gula pasir', 'kg', 3, 10, 17000],
  ['Garam', 'kg', 1, 5, 12000],
  ['Mentega', 'kg', 3, 12, 110000],
  ['Telur', 'butir', 60, 200, 2200],
  ['Susu cair', 'liter', 5, 20, 18000],
  ['Cream cheese', 'kg', 3, 6, 120000],
  ['Selai blueberry', 'kg', 1, 4, 65000],
  ['Cranberry kering', 'kg', 1, 3, 90000],
  ['Walnut', 'kg', 1, 3, 160000],
  ['Selai cokelat hazelnut', 'kg', 1, 4, 85000],
  ['Dark chocolate', 'kg', 2, 6, 120000],
  ['Bubuk espresso', 'kg', 0.5, 1.5, 250000],
  ['Bawang putih', 'kg', 0.5, 2, 38000],
  ['Daging sei sapi', 'kg', 1, 3, 180000],
];

// [nama bahan, jenis, jumlah, hari relatif terhadap hari ini, catatan, total belanja (hanya untuk "masuk")]
// Harga tiap belanja menjadi titik harga bahan pada tanggalnya. Beberapa sengaja berbeda dari harga awal
// (tepung, mentega, telur naik) supaya terlihat bahwa biaya pesanan mengikuti harga pada tanggal kirimnya.
const MOVEMENTS = [
  ['Tepung roti (bread flour)', 'digunakan', 12, -6, 'Produksi untuk jadwal Selasa'],
  ['Tepung roti (bread flour)', 'masuk', 25, -4, 'Belanja mingguan', 375000],
  ['Tepung roti (bread flour)', 'digunakan', 9, -2, 'Produksi untuk jadwal Jumat'],
  ['Cream cheese', 'digunakan', 2.5, -3, null],
  ['Cream cheese', 'terbuang', 0.5, -1, 'Kemasan rusak'],
  ['Cream cheese', 'masuk', 3, -2, 'Belanja cream cheese', 360000],
  ['Walnut', 'digunakan', 2.5, -2, null],
  ['Mentega', 'digunakan', 5, -3, null],
  ['Mentega', 'masuk', 5, -3, 'Belanja mentega', 575000],
  ['Telur', 'digunakan', 70, -3, null],
  ['Telur', 'terbuang', 4, -2, 'Pecah saat pengiriman bahan'],
  ['Telur', 'masuk', 120, -1, 'Belanja telur', 276000],
  ['Selai blueberry', 'digunakan', 1.2, -3, null],
  ['Dark chocolate', 'masuk', 3, -5, 'Belanja bahan brownies', 360000],
  ['Susu cair', 'keluar', 2, -1, 'Dipinjam untuk keperluan lain'],
];

// Catatan harga harian tanpa belanja (misalnya cek harga pasar): [nama bahan, hari relatif, harga per satuan, catatan]
const MANUAL_PRICES = [['Gula pasir', -2, 17500, 'Harga pasar naik (cek warung langganan)']];

// Resep contoh: jumlah bahan untuk SATU unit produk, dalam satuan bahan (kg, liter, atau butir).
// Angka ini rekaan untuk demo, bukan resep Tewiwi. Produk paket (Paket Alit) tidak punya resep sendiri:
// resepnya disusun otomatis dari isi paket di bawah (lihat PACKAGES).
const SD = 'Starter sourdough (ragi alami)';
const FLOUR = 'Tepung roti (bread flour)';
const RECIPES = {
  'Korean Garlic Creamcheese': [[FLOUR, 0.09], [SD, 0.02], ['Mentega', 0.015], ['Cream cheese', 0.03], ['Bawang putih', 0.006], ['Garam', 0.002], ['Gula pasir', 0.005], ['Telur', 0.2]],
  'Blueberry Cheese Crumble': [[FLOUR, 0.09], [SD, 0.02], ['Mentega', 0.02], ['Cream cheese', 0.03], ['Selai blueberry', 0.03], ['Gula pasir', 0.01], ['Garam', 0.002]],
  'Cranberry Walnut Creamcheese': [[FLOUR, 0.09], [SD, 0.02], ['Mentega', 0.015], ['Cream cheese', 0.03], ['Cranberry kering', 0.02], ['Walnut', 0.02], ['Gula pasir', 0.008], ['Garam', 0.002]],
  'Dusty Choco Hazelnut': [[FLOUR, 0.09], [SD, 0.02], ['Mentega', 0.02], ['Selai cokelat hazelnut', 0.035], ['Dark chocolate', 0.015], ['Gula pasir', 0.008], ['Garam', 0.002]],
  'Salt Bread Original': [[FLOUR, 0.08], ['Mentega', 0.03], ['Susu cair', 0.04], ['Gula pasir', 0.005], ['Garam', 0.002], ['Telur', 0.2]],
  'Sei Cheese Salt Bread (Sei Sapi + Cheese)': [[FLOUR, 0.08], ['Mentega', 0.03], ['Susu cair', 0.04], ['Daging sei sapi', 0.04], ['Cream cheese', 0.02], ['Garam', 0.002]],
  'Shokupan Loaf (Roti Tawar)': [[FLOUR, 0.35], ['Susu cair', 0.2], ['Mentega', 0.04], ['Gula pasir', 0.03], ['Garam', 0.006], ['Telur', 1]],
  'Country Bread': [[FLOUR, 0.6], [SD, 0.12], ['Garam', 0.012]],
  'Espresso Fudgy Brownies (S, 10x5)': [['Dark chocolate', 0.04], ['Mentega', 0.03], ['Gula pasir', 0.04], ['Telur', 0.5], [FLOUR, 0.015], ['Bubuk espresso', 0.002]],
  'Espresso Fudgy Brownies (L, 10x20)': [['Dark chocolate', 0.16], ['Mentega', 0.12], ['Gula pasir', 0.16], ['Telur', 2], [FLOUR, 0.06], ['Bubuk espresso', 0.008]],
};

// Isi paket (contoh): [nama paket, [[nama produk isi, jumlah produk isi untuk SATU paket], ...]].
// Menu Tewiwi menyebut Paket Alit = 11 varian roti kecil + espresso brownies. Karena roti mini belum jadi produk sendiri,
// angkanya didekati dengan 0,4 roti ukuran biasa untuk tiap 6 varian roti di katalog (sekitar 11 roti mini) ditambah 1 brownies S.
// Ini asumsi demo: ubah lewat tombol "Isi paket" di halaman Produk bila isi sebenarnya berbeda.
export const PACKAGES = {
  'Paket Alit (Semua Varian)': [
    ['Espresso Fudgy Brownies (S, 10x5)', 1],
    ['Korean Garlic Creamcheese', 0.4],
    ['Blueberry Cheese Crumble', 0.4],
    ['Cranberry Walnut Creamcheese', 0.4],
    ['Dusty Choco Hazelnut', 0.4],
    ['Salt Bread Original', 0.4],
    ['Sei Cheese Salt Bread (Sei Sapi + Cheese)', 0.4],
  ],
};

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
      'TRUNCATE payroll_entries, employees, product_components, product_ingredients, ingredient_prices, stock_movements, ingredients, order_items, orders, delivery_schedules, products, users RESTART IDENTITY CASCADE',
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
  for (const [name, unit, minStock, initial, unitCost] of INGREDIENTS) {
    const {
      rows: [i],
    } = await db.query('INSERT INTO ingredients (name, unit, min_stock) VALUES ($1, $2, $3) RETURNING id', [name, unit, minStock]);
    ingredientIds[name] = i.id;
    await db.query(
      `INSERT INTO ingredient_prices (ingredient_id, effective_on, unit_price, note, created_by) VALUES ($1, $2, $3, 'Harga awal (data contoh)', $4)`,
      [i.id, addDays(t, -14), unitCost, owner.id],
    );
    await db.query(
      `INSERT INTO stock_movements (ingredient_id, movement_type, quantity, occurred_on, note, created_by)
       VALUES ($1, 'awal', $2, $3, 'Stok awal (data contoh)', $4)`,
      [i.id, initial, addDays(t, -10), owner.id],
    );
  }
  for (const [name, type, qty, dayOffset, note, totalCost] of MOVEMENTS) {
    await db.query(
      `INSERT INTO stock_movements (ingredient_id, movement_type, quantity, occurred_on, note, created_by, total_cost)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [ingredientIds[name], type, qty, addDays(t, dayOffset), note, owner.id, totalCost ?? null],
    );
  }
  for (const [name, dayOffset, price, note] of MANUAL_PRICES) {
    await db.query(
      `INSERT INTO ingredient_prices (ingredient_id, effective_on, unit_price, note, created_by) VALUES ($1, $2, $3, $4, $5)`,
      [ingredientIds[name], addDays(t, dayOffset), price, note, owner.id],
    );
  }
  for (const [product, lines] of Object.entries(RECIPES)) {
    for (const [ingredient, quantity] of lines) {
      await db.query('INSERT INTO product_ingredients (product_id, ingredient_id, quantity) VALUES ($1, $2, $3)', [productIds[product], ingredientIds[ingredient], quantity]);
    }
  }
  // Paket: isi paket dicatat, lalu resepnya disusun dari resep produk isinya.
  for (const [pack, parts] of Object.entries(PACKAGES)) {
    for (const [component, quantity] of parts) {
      await db.query('INSERT INTO product_components (package_id, component_id, quantity) VALUES ($1, $2, $3)', [productIds[pack], productIds[component], quantity]);
    }
    await rebuildPackageRecipe(db, productIds[pack]);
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
