import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError, mapDbError } from '../lib/errors.js';
import { parse, parseId, text, optionalText, posNumber, nonNegNumber, isoDate, MOVEMENT_TYPES } from '../lib/validate.js';
import { monthRange, today } from '../lib/clock.js';
import { MAX_PURCHASE_TOTAL, MAX_UNIT_COST, assertUnitPrice, purchaseSummary } from '../lib/costs.js';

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
  // null menghapus harga; angka mengganti harga acuan.
  unit_cost: unitCost('Harga per satuan').nullable().optional(),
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
    // Bila true, harga per satuan bahan ikut diperbarui dari pembelian ini.
    update_price: z.boolean({ invalid_type_error: 'Pengaturan harga tidak valid' }).default(true),
  })
  .superRefine((v, ctx) => {
    if (v.total_cost != null && v.movement_type !== 'masuk') {
      ctx.addIssue({ code: 'custom', path: ['total_cost'], message: 'Harga belanja hanya bisa dicatat untuk bahan masuk' });
    }
  });
const purchasePatchSchema = z.object({ total_cost: totalCost('Total harga belanja').nullable() });
const purchasesQuery = z.object({ from: isoDate('Tanggal awal').optional(), to: isoDate('Tanggal akhir').optional() });

// awal dan masuk menambah stok; keluar, digunakan, dan terbuang mengurangi stok.
const STOCK_EXPR = `COALESCE(SUM(CASE WHEN m.movement_type IN ('awal','masuk') THEN m.quantity ELSE -m.quantity END), 0)`;

const INGREDIENT_SELECT = `
  SELECT i.id, i.name, i.unit, i.min_stock, i.unit_cost, i.note, i.is_active,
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

// Pembelian terbaru yang mencantumkan harga menentukan harga per satuan bahan.
const LATEST_PRICED_PURCHASE = `
  SELECT id FROM stock_movements
  WHERE ingredient_id = $1 AND movement_type = 'masuk' AND total_cost IS NOT NULL
  ORDER BY occurred_on DESC, id DESC LIMIT 1`;

async function syncPriceFromMovement(c, ingredientId, movementId) {
  await c.query(
    `UPDATE ingredients i SET unit_cost = ROUND(m.total_cost::numeric / m.quantity, 2)
     FROM stock_movements m WHERE m.id = $2 AND i.id = m.ingredient_id AND i.id = $1`,
    [ingredientId, movementId],
  );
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
          } = await c.query('INSERT INTO ingredients (name, unit, min_stock, unit_cost, note) VALUES ($1, $2, $3, $4, $5) RETURNING id', [
            p.name,
            p.unit,
            p.min_stock,
            p.unit_cost ?? null,
            p.note ?? null,
          ]);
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
                      (SELECT unit_cost IS NOT NULL FROM ingredients WHERE id = $1) AS priced`,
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
               is_active = COALESCE($7, is_active),
               unit_cost = CASE WHEN $8::boolean THEN $9::numeric ELSE unit_cost END
             WHERE id = $1`,
            [id, p.name ?? null, p.unit ?? null, p.min_stock ?? null, 'note' in p, p.note ?? null, p.is_active ?? null, 'unit_cost' in p, p.unit_cost ?? null],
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
      if (p.total_cost != null) assertUnitPrice(p.total_cost, p.quantity);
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
        const occurredOn = p.occurred_on ?? today();
        const {
          rows: [movement],
        } = await c.query(
          `INSERT INTO stock_movements (ingredient_id, movement_type, quantity, occurred_on, note, created_by, total_cost)
           VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [id, p.movement_type, p.quantity, occurredOn, p.note ?? null, req.user?.id ?? null, p.total_cost ?? null],
        );
        // Harga acuan hanya berubah bila ini pembelian bertanggal terbaru, supaya struk lama yang baru diinput tidak menimpa harga terkini.
        if (p.total_cost != null && p.update_price) {
          const {
            rows: [latest],
          } = await c.query(LATEST_PRICED_PURCHASE, [id]);
          if (latest?.id === movement.id) await syncPriceFromMovement(c, id, movement.id);
        }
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
        } = await c.query('SELECT id, movement_type, quantity::float8 AS quantity FROM stock_movements WHERE id = $1 AND ingredient_id = $2 FOR UPDATE', [movementId, id]);
        if (!m) throw new ApiError(404, 'MOVEMENT_NOT_FOUND', 'Catatan stok tidak ditemukan');
        if (m.movement_type !== 'masuk') throw new ApiError(409, 'NOT_A_PURCHASE', 'Harga hanya bisa diubah pada catatan bahan masuk');
        if (p.total_cost != null) assertUnitPrice(p.total_cost, m.quantity);

        const {
          rows: [before],
        } = await c.query(LATEST_PRICED_PURCHASE, [id]);
        await c.query('UPDATE stock_movements SET total_cost = $2 WHERE id = $1', [movementId, p.total_cost]);
        const {
          rows: [after],
        } = await c.query(LATEST_PRICED_PURCHASE, [id]);
        // Harga acuan mengikuti pembelian berharga yang paling baru, baik sebelum maupun sesudah koreksi.
        if (after && (before?.id === movementId || after.id === movementId)) await syncPriceFromMovement(c, id, after.id);
      });
      res.json({ data: await fetchIngredient(db, id) });
    }),
  );

  return r;
}
