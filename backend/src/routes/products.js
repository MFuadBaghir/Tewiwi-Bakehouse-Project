import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError, mapDbError } from '../lib/errors.js';
import { parse, parseId, text, optionalText, nonNegInt, posInt } from '../lib/validate.js';

const createSchema = z.object({
  name: text('Nama produk', { max: 120 }),
  category: text('Kategori', { max: 60 }).default('Lainnya'),
  price: nonNegInt('Harga'),
  capacity_units: posInt('Unit kapasitas').default(1),
  shelf_life_note: optionalText('Catatan daya tahan', { max: 300 }).optional(),
  is_active: z.boolean({ invalid_type_error: 'Status aktif tidak valid' }).default(true),
});
const updateSchema = createSchema.partial().extend({
  category: text('Kategori', { max: 60 }).optional(),
  capacity_units: posInt('Unit kapasitas').optional(),
  is_active: z.boolean({ invalid_type_error: 'Status aktif tidak valid' }).optional(),
});

const COLUMNS = 'id, name, category, price, capacity_units, shelf_life_note, is_active, created_at, updated_at';

export default function productsRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (req, res) => {
      const where = req.query.active === 'true' ? 'WHERE is_active' : req.query.active === 'false' ? 'WHERE NOT is_active' : '';
      const { rows } = await db.query(`SELECT ${COLUMNS} FROM products ${where} ORDER BY category, name`);
      res.json({ data: rows });
    }),
  );

  r.post(
    '/',
    ah(async (req, res) => {
      const p = parse(createSchema, req.body);
      try {
        const { rows } = await db.query(
          `INSERT INTO products (name, category, price, capacity_units, shelf_life_note, is_active)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${COLUMNS}`,
          [p.name, p.category, p.price, p.capacity_units, p.shelf_life_note ?? null, p.is_active],
        );
        res.status(201).json({ data: rows[0] });
      } catch (err) {
        throw mapDbError(err, 'Nama produk sudah dipakai');
      }
    }),
  );

  r.put(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const p = parse(updateSchema, req.body);
      try {
        const { rows } = await db.query(
          `UPDATE products SET
             name = COALESCE($2, name),
             category = COALESCE($3, category),
             price = COALESCE($4, price),
             capacity_units = COALESCE($5, capacity_units),
             shelf_life_note = CASE WHEN $6::boolean THEN $7 ELSE shelf_life_note END,
             is_active = COALESCE($8, is_active),
             updated_at = now()
           WHERE id = $1 RETURNING ${COLUMNS}`,
          [id, p.name ?? null, p.category ?? null, p.price ?? null, p.capacity_units ?? null, 'shelf_life_note' in p, p.shelf_life_note ?? null, p.is_active ?? null],
        );
        if (rows.length === 0) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
        res.json({ data: rows[0] });
      } catch (err) {
        throw mapDbError(err, 'Nama produk sudah dipakai');
      }
    }),
  );

  r.delete(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      try {
        const { rowCount } = await db.query('DELETE FROM products WHERE id = $1', [id]);
        if (rowCount === 0) throw new ApiError(404, 'PRODUCT_NOT_FOUND', 'Produk tidak ditemukan');
        res.status(204).end();
      } catch (err) {
        if (err?.code === '23503') {
          throw new ApiError(409, 'PRODUCT_IN_USE', 'Produk sudah dipakai pada pesanan. Nonaktifkan produk ini saja.');
        }
        throw err;
      }
    }),
  );

  return r;
}
