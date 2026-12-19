import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError, mapDbError } from '../lib/errors.js';
import { parse, parseId, text, optionalText, posNumber, nonNegNumber, isoDate, MOVEMENT_TYPES } from '../lib/validate.js';
import { monthRange, today } from '../lib/clock.js';
import { MAX_PURCHASE_TOTAL, MAX_UNIT_COST, assertPriceDateNotFuture, assertUnitPrice, purchaseSummary, r1 } from '../lib/costs.js';

// Harga per satuan: maksimal 2 angka di belakang koma (kolom NUMERIC(14,2)).
const unitCost = (name) =>
  z
    .number({ required_error: `${name} wajib diisi`, invalid_type_error: `${name} harus berupa angka` })
    .min(0, `${name} tidak boleh negatif`)
    .max(MAX_UNIT_COST, `${name} terlalu besar`)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, `${name} maksimal 2 angka di belakang koma`);

const totalCost = (name) =>
  z
    .number({ required_error: `${name} wajib diisi`, invalid_type_error: `${name} harus berupa angka` })
    .int(`${name} harus bilangan bulat dalam rupiah`)
    .positive(`${name} harus lebih dari 0`)
    .max(MAX_PURCHASE_TOTAL, `${name} terlalu besar`);

const createSchema = z.object({
  name: text('Nama bahan', { max: 120 }),
  unit: text('Satuan', { max: 20 }),
  min_stock: nonNegNumber('Batas stok minimum').default(0),
  initial_stock: nonNegNumber('Stok awal').default(0),
  unit_cost: unitCost('Harga per satuan').nullish(),
  note: optionalText('Catatan', { max: 300 }).optional(),
});
const updateSchema = z.object({
  name: text('Nama bahan', { max: 120 }).optional(),
  unit: text('Satuan', { max: 20 }).optional(),
  min_stock: nonNegNumber('Batas stok minimum').optional(),
  note: optionalText('Catatan', { max: 300 }).optional(),
  is_active: z.boolean({ invalid_type_error: 'Status aktif tidak valid' }).optional(),
});
const movementSchema = z
  .object({
    movement_type: z.enum(MOVEMENT_TYPES, { errorMap: () => ({ message: `Jenis catatan harus salah satu dari: ${MOVEMENT_TYPES.join(', ')}` }) }),
    quantity: posNumber('Jumlah'),
    occurred_on: isoDate('Tanggal').optional(),
    note: optionalText('Catatan', { max: 300 }).optional(),
    // Total uang yang dibayar untuk pembelian ini (hanya untuk bahan masuk).
    total_cost: totalCost('Total harga belanja').nullish(),
  })
  .superRefine((v, ctx) => {
    if (v.total_cost != null && v.movement_type !== 'masuk') {
      ctx.addIssue({ code: 'custom', path: ['total_cost'], message: 'Harga belanja hanya bisa dicatat untuk bahan masuk' });
    }
  });
// Catatan harga manual (misalnya harga pasar hari ini). Satu bahan hanya punya satu catatan manual per tanggal.
const priceSchema = z.object({
  unit_price: unitCost('Harga per satuan'),
  effective_on: isoDate('Tanggal harga').optional(),
  note: optionalText('Catatan', { max: 300 }).optional(),
});
const purchasePatchSchema = z.object({ total_cost: totalCost('Total harga belanja').nullable() });
const purchasesQuery = z.object({ from: isoDate('Tanggal awal').optional(), to: isoDate('Tanggal akhir').optional() });

// Urutan "terbaru" pada riwayat harga. Harus sama dengan urutan di fungsi SQL ingredient_price_on.
export const PRICE_ORDER = 'l.effective_on DESC, l.created_at DESC, l.source DESC, l.ref_id DESC';
function latestPrice(column, offset = 0) {
  return `(SELECT l.${column} FROM ingredient_price_log l WHERE l.ingredient_id = i.id ORDER BY ${PRICE_ORDER} LIMIT 1 OFFSET ${offset})`;
}

// awal dan masuk menambah stok; keluar, digunakan, dan terbuang mengurangi stok.
const STOCK_EXPR = `COALESCE(SUM(CASE WHEN m.movement_type IN ('awal','masuk') THEN m.quantity ELSE -m.quantity END), 0)`;

const INGREDIENT_SELECT = `
  SELECT i.id, i.name, i.unit, i.min_stock, i.note, i.is_active,
         ingredient_price_on(i.id, 'infinity'::date)::float8 AS unit_cost,
         ${latestPrice('effective_on')} AS price_as_of,
         ${latestPrice('source')} AS price_source,
         ${latestPrice('unit_price', 1)}::float8 AS prev_unit_cost,
         ${STOCK_EXPR}::float8 AS stock,
         COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'masuk'), 0)::float8 AS total_masuk,
         COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'keluar'), 0)::float8 AS total_keluar,
         COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'digunakan'), 0)::float8 AS total_digunakan,
         COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'terbuang'), 0)::float8 AS total_terbuang,
         MAX(m.occurred_on) FILTER (WHERE m.movement_type = 'masuk' AND m.total_cost IS NOT NULL) AS last_purchase_on,
         (SELECT COUNT(*) FROM product_ingredients pi WHERE pi.ingredient_id = i.id)::int AS recipe_count
  FROM ingredients i
  LEFT JOIN stock_movements m ON m.ingredient_id = i.id
`;

const withDerived = (row) => ({
  ...row,
  is_low: row.min_stock > 0 && row.stock <= row.min_stock,
  stock_value: row.unit_cost == null ? null : Math.round(row.stock * row.unit_cost),
  // Perubahan harga terkini dibanding catatan harga sebelumnya (persen), null bila belum ada pembanding.
  price_change_pct: row.unit_cost != null && row.prev_unit_cost > 0 ? r1(((row.unit_cost - row.prev_unit_cost) / row.prev_unit_cost) * 100) : null,
});

export async function fetchIngredient(db, id) {
  const { rows } = await db.query(`${INGREDIENT_SELECT} WHERE i.id = $1 GROUP BY i.id`, [id]);
  if (rows.length === 0) throw new ApiError(404, 'INGREDIENT_NOT_FOUND', 'Bahan tidak ditemukan');
  return withDerived(rows[0]);
}

export async function listIngredients(db) {
  const { rows } = await db.query(`${INGREDIENT_SELECT} GROUP BY i.id ORDER BY i.is_active DESC, i.name`);
  return rows.map(withDerived);
}

export default function ingredientsRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (_req, res) => {
      res.json({ data: await listIngredients(db) });
    }),
  );

  // Daftar belanja bahan pada rentang tanggal (bawaan: bulan ini), beserta totalnya.
  r.get(
    '/purchases',
    ah(async (req, res) => {
      const q = parse(purchasesQuery, req.query);
      const range = monthRange(today());
      const from = q.from ?? range.from;
      const to = q.to ?? range.to;
      if (from > to) throw new ApiError(400, 'VALIDATION_ERROR', 'Tanggal awal tidak boleh setelah tanggal akhir');
      const { rows } = await db.query(
        `SELECT m.id, m.ingredient_id, i.name AS ingredient_name, i.unit, m.quantity::float8 AS quantity, m.total_cost,
                ROUND(m.total_cost::numeric / m.quantity, 2)::float8 AS unit_cost, m.occurred_on, m.note
         FROM stock_movements m JOIN ingredients i ON i.id = m.ingredient_id
         WHERE m.movement_type = 'masuk' AND m.occurred_on BETWEEN $1 AND $2
         ORDER BY m.occurred_on DESC, m.id DESC LIMIT 500`,
        [from, to],
      );
      res.json({ data: { period: { from, to }, ...(await purchaseSummary(db, from, to)), items: rows } });
    }),
  );

  r.post(
    '/',
    ah(async (req, res) => {
      const p = parse(createSchema, req.body);
      let id;
      try {
        id = await db.tx(async (c) => {
          const {
            rows: [row],
          } = await c.query('INSERT INTO ingredients (name, unit, min_stock, note) VALUES ($1, $2, $3, $4) RETURNING id', [p.name, p.unit, p.min_stock, p.note ?? null]);
          // Harga awal (opsional) dicatat sebagai catatan harga hari ini; harga berikutnya lewat belanja atau "Catat harga".
          if (p.unit_cost != null) {
            await c.query(
              `INSERT INTO ingredient_prices (ingredient_id, effective_on, unit_price, note, created_by) VALUES ($1, $2, $3, 'Harga awal', $4)`,
              [row.id, today(), p.unit_cost, req.user?.id ?? null],
            );
          }
          if (p.initial_stock > 0) {
            await c.query(
              `INSERT INTO stock_movements (ingredient_id, movement_type, quantity, occurred_on, note, created_by)
               VALUES ($1, 'awal', $2, $3, 'Stok awal', $4)`,
              [row.id, p.initial_stock, today(), req.user?.id ?? null],
            );
          }
          return row.id;
        });
      } catch (err) {
        throw mapDbError(err, 'Nama bahan sudah dipakai');
      }
      res.status(201).json({ data: await fetchIngredient(db, id) });
    }),
  );

  r.put(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const p = parse(updateSchema, req.body);
      try {
        await db.tx(async (c) => {
          const {
            rows: [current],
          } = await c.query('SELECT id, unit FROM ingredients WHERE id = $1 FOR UPDATE', [id]);
          if (!current) throw new ApiError(404, 'INGREDIENT_NOT_FOUND', 'Bahan tidak ditemukan');
          // Mengganti satuan setelah ada stok, harga, atau resep membuat semua angka lama salah arti (kg menjadi gram, dst).
          if (p.unit !== undefined && p.unit !== current.unit) {
            const {
              rows: [used],
            } = await c.query(
              `SELECT (SELECT COUNT(*) FROM stock_movements WHERE ingredient_id = $1)::int AS movements,
                      (SELECT COUNT(*) FROM product_ingredients WHERE ingredient_id = $1)::int AS recipes,
                      EXISTS (SELECT 1 FROM ingredient_price_log WHERE ingredient_id = $1) AS priced`,
              [id],
            );
            if (used.movements > 0 || used.recipes > 0 || used.priced) {
              throw new ApiError(
                409,
                'UNIT_LOCKED',
                'Satuan tidak bisa diubah karena bahan ini sudah punya stok, harga, atau resep. Buat bahan baru dengan satuan yang diinginkan, lalu nonaktifkan bahan lama.',
              );
            }
          }
          await c.query(
            `UPDATE ingredients SET
               name = COALESCE($2, name),
               unit = COALESCE($3, unit),
               min_stock = COALESCE($4, min_stock),
               note = CASE WHEN $5::boolean THEN $6 ELSE note END,
               is_active = COALESCE($7, is_active)
             WHERE id = $1`,
            [id, p.name ?? null, p.unit ?? null, p.min_stock ?? null, 'note' in p, p.note ?? null, p.is_active ?? null],
          );
        });
      } catch (err) {
        throw mapDbError(err, 'Nama bahan sudah dipakai');
      }
      res.json({ data: await fetchIngredient(db, id) });
    }),
  );

  r.delete(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const {
        rows: recipeUse,
      } = await db.query(
        `SELECT p.name FROM product_ingredients pi JOIN products p ON p.id = pi.product_id WHERE pi.ingredient_id = $1 ORDER BY p.name`,
        [id],
      );
      if (recipeUse.length > 0) {
        throw new ApiError(
          409,
          'INGREDIENT_IN_USE',
          `Bahan dipakai pada resep: ${recipeUse.map((x) => x.name).join(', ')}. Hapus dari resep terlebih dahulu, atau nonaktifkan bahan ini saja.`,
        );
      }
      try {
        const { rowCount } = await db.query('DELETE FROM ingredients WHERE id = $1', [id]);
        if (rowCount === 0) throw new ApiError(404, 'INGREDIENT_NOT_FOUND', 'Bahan tidak ditemukan');
        res.status(204).end();
      } catch (err) {
        if (err?.code === '23503') {
          throw new ApiError(409, 'INGREDIENT_IN_USE', 'Bahan sudah memiliki riwayat stok. Nonaktifkan bahan ini saja.');
        }
        throw err;
      }
    }),
  );

  r.get(
    '/:id/movements',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      await fetchIngredient(db, id);
      const { rows } = await db.query(
        `SELECT m.id, m.ingredient_id, m.movement_type, m.quantity::float8 AS quantity, m.occurred_on, m.note, m.created_at,
                m.total_cost, ROUND(m.total_cost::numeric / m.quantity, 2)::float8 AS unit_cost,
                m.schedule_id, s.delivery_date AS schedule_date, u.name AS created_by_name
         FROM stock_movements m
         LEFT JOIN users u ON u.id = m.created_by
         LEFT JOIN delivery_schedules s ON s.id = m.schedule_id
         WHERE m.ingredient_id = $1 ORDER BY m.occurred_on DESC, m.id DESC LIMIT 200`,
        [id],
      );
      res.json({ data: rows });
    }),
  );

  r.post(
    '/:id/movements',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const p = parse(movementSchema, req.body);
      if (p.total_cost != null) {
        assertUnitPrice(p.total_cost, p.quantity);
        assertPriceDateNotFuture(p.occurred_on ?? today(), 'Tanggal belanja');
      }
      await db.tx(async (c) => {
        const {
          rows: [ingredient],
        } = await c.query('SELECT id, name, unit, is_active FROM ingredients WHERE id = $1 FOR UPDATE', [id]);
        if (!ingredient) throw new ApiError(404, 'INGREDIENT_NOT_FOUND', 'Bahan tidak ditemukan');
        if (p.movement_type !== 'masuk') {
          const {
            rows: [{ stock }],
          } = await c.query(`SELECT ${STOCK_EXPR}::float8 AS stock FROM stock_movements m WHERE m.ingredient_id = $1`, [id]);
          if (p.quantity > stock + 1e-9) {
            throw new ApiError(
              409,
              'INSUFFICIENT_STOCK',
              `Stok ${ingredient.name} tidak cukup: tersisa ${stock} ${ingredient.unit}, diminta ${p.quantity} ${ingredient.unit}`,
              { stock, requested: p.quantity },
            );
          }
        }
        // Belanja yang mencantumkan total harga otomatis menjadi titik harga bahan pada tanggal belanja (lihat view ingredient_price_log).
        await c.query(
          `INSERT INTO stock_movements (ingredient_id, movement_type, quantity, occurred_on, note, created_by, total_cost)
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [id, p.movement_type, p.quantity, p.occurred_on ?? today(), p.note ?? null, req.user?.id ?? null, p.total_cost ?? null],
        );
      });
      res.status(201).json({ data: await fetchIngredient(db, id) });
    }),
  );

  // Koreksi harga pembelian. Jumlah dan jenis catatan tidak bisa diubah agar riwayat stok tetap utuh.
  r.patch(
    '/:id/movements/:movementId',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const movementId = parseId(req.params.movementId, 'ID catatan');
      const p = parse(purchasePatchSchema, req.body);
      await db.tx(async (c) => {
        const {
          rows: [ingredient],
        } = await c.query('SELECT id FROM ingredients WHERE id = $1 FOR UPDATE', [id]);
        if (!ingredient) throw new ApiError(404, 'INGREDIENT_NOT_FOUND', 'Bahan tidak ditemukan');
        const {
          rows: [m],
        } = await c.query('SELECT id, movement_type, occurred_on, quantity::float8 AS quantity FROM stock_movements WHERE id = $1 AND ingredient_id = $2 FOR UPDATE', [movementId, id]);
        if (!m) throw new ApiError(404, 'MOVEMENT_NOT_FOUND', 'Catatan stok tidak ditemukan');
        if (m.movement_type !== 'masuk') throw new ApiError(409, 'NOT_A_PURCHASE', 'Harga hanya bisa diubah pada catatan bahan masuk');
        if (p.total_cost != null) {
          assertUnitPrice(p.total_cost, m.quantity);
          assertPriceDateNotFuture(m.occurred_on, 'Tanggal belanja');
        }
        // Riwayat harga dan biaya bahan mengikuti koreksi ini, karena dihitung langsung dari catatan belanja.
        await c.query('UPDATE stock_movements SET total_cost = $2 WHERE id = $1', [movementId, p.total_cost]);
      });
      res.json({ data: await fetchIngredient(db, id) });
    }),
  );

  // Riwayat harga satu bahan: belanja yang mencantumkan harga dan catatan harga manual, terbaru dulu.
  r.get(
    '/:id/prices',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      await fetchIngredient(db, id);
      const { rows } = await db.query(
        `SELECT l.source, l.ref_id, l.effective_on, l.unit_price::float8 AS unit_price,
                m.quantity::float8 AS quantity, m.total_cost, COALESCE(m.note, p.note) AS note
         FROM ingredient_price_log l
         LEFT JOIN stock_movements m ON l.source = 'belanja' AND m.id = l.ref_id
         LEFT JOIN ingredient_prices p ON l.source = 'manual' AND p.id = l.ref_id
         WHERE l.ingredient_id = $1
         ORDER BY ${PRICE_ORDER} LIMIT 200`,
        [id],
      );
      const data = rows.map((row, i) => {
        const older = rows[i + 1];
        return {
          ...row,
          is_current: i === 0,
          deletable: row.source === 'manual',
          change_pct: older && older.unit_price > 0 ? r1(((row.unit_price - older.unit_price) / older.unit_price) * 100) : null,
        };
      });
      res.json({ data });
    }),
  );

  // Mencatat harga bahan pada suatu tanggal tanpa belanja (misalnya cek harga pasar pagi ini).
  // Mencatat ulang pada tanggal yang sama mengganti catatan sebelumnya.
  r.post(
    '/:id/prices',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const p = parse(priceSchema, req.body);
      const date = p.effective_on ?? today();
      assertPriceDateNotFuture(date);
      await db.tx(async (c) => {
        const {
          rows: [ingredient],
        } = await c.query('SELECT id FROM ingredients WHERE id = $1 FOR UPDATE', [id]);
        if (!ingredient) throw new ApiError(404, 'INGREDIENT_NOT_FOUND', 'Bahan tidak ditemukan');
        await c.query(
          `INSERT INTO ingredient_prices (ingredient_id, effective_on, unit_price, note, created_by)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (ingredient_id, effective_on)
           DO UPDATE SET unit_price = EXCLUDED.unit_price, note = EXCLUDED.note, created_by = EXCLUDED.created_by, created_at = now()`,
          [id, date, p.unit_price, p.note ?? null, req.user?.id ?? null],
        );
      });
      res.status(201).json({ data: await fetchIngredient(db, id) });
    }),
  );

  // Hanya catatan manual yang bisa dihapus. Harga dari belanja dikoreksi lewat catatan belanjanya.
  r.delete(
    '/:id/prices/:priceId',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const priceId = parseId(req.params.priceId, 'ID harga');
      const { rowCount } = await db.query('DELETE FROM ingredient_prices WHERE id = $1 AND ingredient_id = $2', [priceId, id]);
      if (rowCount === 0) throw new ApiError(404, 'PRICE_NOT_FOUND', 'Catatan harga tidak ditemukan. Harga dari belanja diubah lewat riwayat stok.');
      res.json({ data: await fetchIngredient(db, id) });
    }),
  );

  return r;
}
