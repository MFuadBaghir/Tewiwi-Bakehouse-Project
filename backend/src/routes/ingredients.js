import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError, mapDbError } from '../lib/errors.js';
import { parse, parseId, text, optionalText, posNumber, nonNegNumber, isoDate, MOVEMENT_TYPES } from '../lib/validate.js';
import { today } from '../lib/clock.js';

const createSchema = z.object({
  name: text('Nama bahan', { max: 120 }),
  unit: text('Satuan', { max: 20 }),
  min_stock: nonNegNumber('Batas stok minimum').default(0),
  initial_stock: nonNegNumber('Stok awal').default(0),
  note: optionalText('Catatan', { max: 300 }).optional(),
});
const updateSchema = z.object({
  name: text('Nama bahan', { max: 120 }).optional(),
  unit: text('Satuan', { max: 20 }).optional(),
  min_stock: nonNegNumber('Batas stok minimum').optional(),
  note: optionalText('Catatan', { max: 300 }).optional(),
  is_active: z.boolean({ invalid_type_error: 'Status aktif tidak valid' }).optional(),
});
const movementSchema = z.object({
  movement_type: z.enum(MOVEMENT_TYPES, { errorMap: () => ({ message: `Jenis catatan harus salah satu dari: ${MOVEMENT_TYPES.join(', ')}` }) }),
  quantity: posNumber('Jumlah'),
  occurred_on: isoDate('Tanggal').optional(),
  note: optionalText('Catatan', { max: 300 }).optional(),
});

// awal dan masuk menambah stok; keluar, digunakan, dan terbuang mengurangi stok.
const STOCK_EXPR = `COALESCE(SUM(CASE WHEN m.movement_type IN ('awal','masuk') THEN m.quantity ELSE -m.quantity END), 0)`;

const INGREDIENT_SELECT = `
  SELECT i.id, i.name, i.unit, i.min_stock, i.note, i.is_active,
         ${STOCK_EXPR}::float8 AS stock,
         COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'masuk'), 0)::float8 AS total_masuk,
         COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'keluar'), 0)::float8 AS total_keluar,
         COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'digunakan'), 0)::float8 AS total_digunakan,
         COALESCE(SUM(m.quantity) FILTER (WHERE m.movement_type = 'terbuang'), 0)::float8 AS total_terbuang
  FROM ingredients i
  LEFT JOIN stock_movements m ON m.ingredient_id = i.id
`;

const withLow = (row) => ({ ...row, is_low: row.min_stock > 0 && row.stock <= row.min_stock });

export async function fetchIngredient(db, id) {
  const { rows } = await db.query(`${INGREDIENT_SELECT} WHERE i.id = $1 GROUP BY i.id`, [id]);
  if (rows.length === 0) throw new ApiError(404, 'INGREDIENT_NOT_FOUND', 'Bahan tidak ditemukan');
  return withLow(rows[0]);
}

export async function listIngredients(db) {
  const { rows } = await db.query(`${INGREDIENT_SELECT} GROUP BY i.id ORDER BY i.is_active DESC, i.name`);
  return rows.map(withLow);
}

export default function ingredientsRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (_req, res) => {
      res.json({ data: await listIngredients(db) });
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
          } = await c.query('INSERT INTO ingredients (name, unit, min_stock, note) VALUES ($1, $2, $3, $4) RETURNING id', [
            p.name,
            p.unit,
            p.min_stock,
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
        const { rowCount } = await db.query(
          `UPDATE ingredients SET
             name = COALESCE($2, name),
             unit = COALESCE($3, unit),
             min_stock = COALESCE($4, min_stock),
             note = CASE WHEN $5::boolean THEN $6 ELSE note END,
             is_active = COALESCE($7, is_active)
           WHERE id = $1`,
          [id, p.name ?? null, p.unit ?? null, p.min_stock ?? null, 'note' in p, p.note ?? null, p.is_active ?? null],
        );
        if (rowCount === 0) throw new ApiError(404, 'INGREDIENT_NOT_FOUND', 'Bahan tidak ditemukan');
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
        `SELECT m.id, m.ingredient_id, m.movement_type, m.quantity::float8 AS quantity, m.occurred_on, m.note, m.created_at, u.name AS created_by_name
         FROM stock_movements m LEFT JOIN users u ON u.id = m.created_by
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
        await c.query(
          `INSERT INTO stock_movements (ingredient_id, movement_type, quantity, occurred_on, note, created_by)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [id, p.movement_type, p.quantity, p.occurred_on ?? today(), p.note ?? null, req.user?.id ?? null],
        );
      });
      res.status(201).json({ data: await fetchIngredient(db, id) });
    }),
  );

  return r;
}
