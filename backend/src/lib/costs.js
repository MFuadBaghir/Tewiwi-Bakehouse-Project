// Perhitungan biaya bahan: menghubungkan resep, harga bahan, pesanan, stok, dan pembelian.
// Harga bahan berubah per tanggal (belanja atau catatan harga harian). Semua angka HPP berasal dari fungsi SQL
// "product_cost_on" (harga pada tanggal tertentu) dan view "product_costs" (harga terkini), supaya halaman mana pun
// menampilkan angka yang sama.
import { ApiError } from './errors.js';
import { today } from './clock.js';

export const MAX_UNIT_COST = 100_000_000;
export const MAX_PURCHASE_TOTAL = 1_000_000_000;

const round = (v, digits) => {
  const f = 10 ** digits;
  return Math.round((v + Number.EPSILON) * f) / f;
};
export const r1 = (v) => round(v, 1);
export const r3 = (v) => round(v, 3);

// Alasan biaya bahan sebuah produk belum lengkap (null bila lengkap).
export function costReason(pc) {
  if (pc.recipe_count === 0) return 'tanpa_resep';
  if (pc.unpriced_count > 0) return 'bahan_tanpa_harga';
  return null;
}
export const COST_REASON_LABEL = {
  tanpa_resep: 'Resep belum diisi',
  bahan_tanpa_harga: 'Ada bahan yang belum punya harga',
};

// Harga per satuan dari total belanja, dibulatkan 2 angka seperti kolom ingredient_prices.unit_price.
export function assertUnitPrice(totalCost, quantity) {
  if (Math.round((totalCost / quantity) * 100) < 1) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Harga per satuan terlalu kecil (di bawah Rp0,01). Periksa total harga dan jumlahnya.');
  }
}

// Harga tidak boleh bertanggal masa depan: harga terkini adalah catatan paling baru, jadi catatan masa depan akan salah dianggap berlaku sekarang.
export function assertPriceDateNotFuture(dateIso, label = 'Tanggal harga') {
  if (dateIso > today()) {
    throw new ApiError(400, 'VALIDATION_ERROR', `${label} tidak boleh di masa depan. Catat harga pada hari belanja atau hari harga itu berlaku.`);
  }
}

export async function purchaseSummary(db, from, to) {
  const {
    rows: [row],
  } = await db.query(
    `SELECT COALESCE(SUM(total_cost), 0)::float8 AS total,
            COUNT(*)::int AS count,
            COUNT(*) FILTER (WHERE total_cost IS NULL)::int AS without_price_count
     FROM stock_movements WHERE movement_type = 'masuk' AND occurred_on BETWEEN $1 AND $2`,
    [from, to],
  );
  return row;
}

// Kelengkapan data biaya: bahan yang dipakai resep tetapi belum punya harga, dan produk dijual yang belum punya resep.
export async function costDataGaps(db) {
  const {
    rows: [row],
  } = await db.query(
    `SELECT
       (SELECT COUNT(*) FROM ingredients i
         WHERE i.is_active AND ingredient_price_on(i.id, 'infinity'::date) IS NULL
           AND EXISTS (SELECT 1 FROM product_ingredients pi WHERE pi.ingredient_id = i.id))::int AS unpriced_ingredients,
       (SELECT COUNT(*) FROM products p JOIN product_costs pc ON pc.product_id = p.id
         WHERE p.is_active AND pc.recipe_count = 0)::int AS products_without_recipe`,
  );
  return row;
}

// Kebutuhan bahan untuk satu jadwal kirim, dari pesanan yang tidak dibatalkan (sama dengan rekap produksi).
// "recorded" adalah pemakaian yang sudah dicatat ke stok dari rekap jadwal ini, jadi pencatatan tidak pernah ganda.
// Harga bahan dan biaya memakai harga yang berlaku pada tanggal kirim jadwal itu.
export async function scheduleNeeds(db, scheduleId) {
  const {
    rows: [schedule],
  } = await db.query('SELECT delivery_date FROM delivery_schedules WHERE id = $1', [scheduleId]);
  const deliveryDate = schedule?.delivery_date;
  const { rows: needRows } = await db.query(
    `SELECT i.id AS ingredient_id, i.name, i.unit, i.is_active, ingredient_price_on(i.id, $2::date) AS unit_cost,
            SUM(oi.quantity * pi.quantity) AS needed
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     JOIN product_ingredients pi ON pi.product_id = oi.product_id
     JOIN ingredients i ON i.id = pi.ingredient_id
     WHERE o.schedule_id = $1 AND o.status <> 'dibatalkan'
     GROUP BY i.id`,
    [scheduleId, deliveryDate],
  );
  const { rows: usedRows } = await db.query(
    `SELECT ingredient_id, SUM(quantity) AS recorded FROM stock_movements
     WHERE schedule_id = $1 AND movement_type = 'digunakan' GROUP BY ingredient_id`,
    [scheduleId],
  );
  const recorded = new Map(usedRows.map((r) => [r.ingredient_id, r.recorded]));

  const ids = [...new Set([...needRows.map((r) => r.ingredient_id), ...usedRows.map((r) => r.ingredient_id)])];
  const stock = new Map();
  const meta = new Map(needRows.map((r) => [r.ingredient_id, r]));
  if (ids.length > 0) {
    const { rows } = await db.query(
      `SELECT i.id, i.name, i.unit, i.is_active, ingredient_price_on(i.id, $2::date) AS unit_cost,
              COALESCE(SUM(CASE WHEN m.movement_type IN ('awal','masuk') THEN m.quantity ELSE -m.quantity END), 0) AS stock
       FROM ingredients i LEFT JOIN stock_movements m ON m.ingredient_id = i.id
       WHERE i.id = ANY($1::int[]) GROUP BY i.id`,
      [ids, deliveryDate],
    );
    for (const r of rows) {
      stock.set(r.id, r.stock);
      if (!meta.has(r.id)) meta.set(r.id, { ingredient_id: r.id, name: r.name, unit: r.unit, is_active: r.is_active, unit_cost: r.unit_cost, needed: 0 });
    }
  }

  const ingredients = ids
    .map((id) => {
      const m = meta.get(id);
      const needed = r3(m.needed);
      const rec = r3(recorded.get(id) ?? 0);
      const remaining = Math.max(0, r3(needed - rec));
      const pending = remaining >= 0.001 ? remaining : 0;
      const inStock = r3(stock.get(id) ?? 0);
      const shortage = Math.max(0, r3(pending - inStock));
      return {
        ingredient_id: id,
        name: m.name,
        unit: m.unit,
        is_active: m.is_active,
        unit_cost: m.unit_cost,
        needed,
        recorded: rec,
        remaining_need: pending,
        surplus_recorded: Math.max(0, r3(rec - needed)),
        stock: inStock,
        shortage,
        enough: shortage === 0,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));

  const { rows: productRows } = await db.query(
    `SELECT oi.product_id, oi.product_name, SUM(oi.quantity)::int AS quantity,
            pc.recipe_count, pc.unpriced_count, pc.unit_cost
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     CROSS JOIN LATERAL product_cost_on(oi.product_id, $2::date) pc
     WHERE o.schedule_id = $1 AND o.status <> 'dibatalkan'
     GROUP BY oi.product_id, oi.product_name, pc.recipe_count, pc.unpriced_count, pc.unit_cost
     ORDER BY oi.product_name`,
    [scheduleId, deliveryDate],
  );
  const incomplete = productRows
    .map((p) => ({ product_id: p.product_id, product_name: p.product_name, quantity: p.quantity, reason: costReason(p) }))
    .filter((p) => p.reason);
  const materialCost = productRows.reduce((s, p) => s + p.quantity * p.unit_cost, 0);

  return {
    ingredients,
    material_cost: materialCost,
    incomplete_products: incomplete,
    cost_complete: incomplete.length === 0,
    has_pending_usage: ingredients.some((i) => i.remaining_need > 0),
  };
}

// Mencatat pemakaian bahan dari rekap satu jadwal ke stok, hanya selisih yang belum tercatat.
export async function recordScheduleUsage(db, { scheduleId, deliveryDate, userId }) {
  return db.tx(async (c) => {
    const {
      rows: [schedule],
    } = await c.query('SELECT id FROM delivery_schedules WHERE id = $1 FOR UPDATE', [scheduleId]);
    if (!schedule) throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Jadwal kirim tidak ditemukan');

    // Kunci bahan yang terlibat (urut ID) agar tidak berebut dengan pencatatan stok lain.
    await c.query(
      `SELECT i.id FROM ingredients i
       WHERE i.id IN (
         SELECT pi.ingredient_id FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         JOIN product_ingredients pi ON pi.product_id = oi.product_id
         WHERE o.schedule_id = $1 AND o.status <> 'dibatalkan')
       ORDER BY i.id FOR UPDATE`,
      [scheduleId],
    );

    const needs = await scheduleNeeds(c, scheduleId);
    const todo = needs.ingredients.filter((i) => i.remaining_need > 0);
    if (todo.length === 0) {
      throw new ApiError(
        409,
        'NOTHING_TO_RECORD',
        needs.ingredients.length === 0
          ? 'Belum ada kebutuhan bahan untuk dicatat. Isi resep produk yang dipesan terlebih dahulu.'
          : 'Pemakaian bahan untuk tanggal ini sudah tercatat semua.',
      );
    }
    const short = todo.filter((i) => !i.enough);
    if (short.length > 0) {
      throw new ApiError(
        409,
        'INSUFFICIENT_STOCK',
        `Stok tidak cukup untuk ${short.map((i) => `${i.name} (kurang ${i.shortage} ${i.unit})`).join(', ')}. Catat bahan masuk dulu, lalu coba lagi.`,
        { shortages: short.map((i) => ({ ingredient_id: i.ingredient_id, name: i.name, unit: i.unit, stock: i.stock, needed: i.remaining_need, shortage: i.shortage })) },
      );
    }
    for (const i of todo) {
      await c.query(
        `INSERT INTO stock_movements (ingredient_id, movement_type, quantity, occurred_on, note, created_by, schedule_id)
         VALUES ($1, 'digunakan', $2, $3, $4, $5, $6)`,
        [i.ingredient_id, i.remaining_need, today(), `Produksi untuk jadwal ${deliveryDate} (dari rekap produksi)`, userId ?? null, scheduleId],
      );
    }
    return todo.map((i) => ({ ingredient_id: i.ingredient_id, name: i.name, unit: i.unit, quantity: i.remaining_need }));
  });
}
