import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError, mapDbError } from '../lib/errors.js';
import { parse, parseId, isoDate, posInt, optionalText } from '../lib/validate.js';
import { prepInfo, today } from '../lib/clock.js';

const createSchema = z.object({
  delivery_date: isoDate('Tanggal kirim'),
  capacity: posInt('Kapasitas'),
  label: optionalText('Label', { max: 80 }).optional(),
  note: optionalText('Catatan', { max: 300 }).optional(),
  is_open: z.boolean({ invalid_type_error: 'Status buka tidak valid' }).default(true),
});
const updateSchema = z.object({
  capacity: posInt('Kapasitas').optional(),
  label: optionalText('Label', { max: 80 }).optional(),
  note: optionalText('Catatan', { max: 300 }).optional(),
  is_open: z.boolean({ invalid_type_error: 'Status buka tidak valid' }).optional(),
});
const listQuery = z.object({
  from: isoDate('Tanggal awal').optional(),
  to: isoDate('Tanggal akhir').optional(),
  upcoming: z.enum(['true', 'false']).optional(),
});

export const SCHEDULE_SELECT = `
  SELECT s.id, s.delivery_date, s.label, s.capacity, s.note, s.is_open,
         COALESCE(SUM(oi.quantity * oi.capacity_units) FILTER (WHERE o.status <> 'dibatalkan'), 0)::int AS used,
         COUNT(DISTINCT o.id) FILTER (WHERE o.status <> 'dibatalkan')::int AS order_count
  FROM delivery_schedules s
  LEFT JOIN orders o ON o.schedule_id = s.id
  LEFT JOIN order_items oi ON oi.order_id = o.id
`;

export function decorateSchedule(row, todayIso = today()) {
  return { ...row, remaining: row.capacity - row.used, ...prepInfo(row.delivery_date, todayIso) };
}

export default function schedulesRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (req, res) => {
      const q = parse(listQuery, req.query);
      const where = [];
      const params = [];
      if (q.upcoming === 'true') {
        params.push(today());
        where.push(`s.delivery_date >= $${params.length}`);
      }
      if (q.from) {
        params.push(q.from);
        where.push(`s.delivery_date >= $${params.length}`);
      }
      if (q.to) {
        params.push(q.to);
        where.push(`s.delivery_date <= $${params.length}`);
      }
      const { rows } = await db.query(
        `${SCHEDULE_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} GROUP BY s.id ORDER BY s.delivery_date`,
        params,
      );
      res.json({ data: rows.map((row) => decorateSchedule(row)) });
    }),
  );

  r.get(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const { rows } = await db.query(`${SCHEDULE_SELECT} WHERE s.id = $1 GROUP BY s.id`, [id]);
      if (rows.length === 0) throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Jadwal kirim tidak ditemukan');
      res.json({ data: decorateSchedule(rows[0]) });
    }),
  );

  r.post(
    '/',
    ah(async (req, res) => {
      const s = parse(createSchema, req.body);
      let id;
      try {
        const { rows } = await db.query(
          `INSERT INTO delivery_schedules (delivery_date, capacity, label, note, is_open)
           VALUES ($1, $2, $3, $4, $5) RETURNING id`,
          [s.delivery_date, s.capacity, s.label ?? null, s.note ?? null, s.is_open],
        );
        id = rows[0].id;
      } catch (err) {
        throw mapDbError(err, `Jadwal kirim untuk tanggal ${s.delivery_date} sudah ada`);
      }
      const { rows } = await db.query(`${SCHEDULE_SELECT} WHERE s.id = $1 GROUP BY s.id`, [id]);
      res.status(201).json({ data: decorateSchedule(rows[0]) });
    }),
  );

  r.put(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const p = parse(updateSchema, req.body);
      await db.tx(async (c) => {
        const { rows } = await c.query('SELECT id FROM delivery_schedules WHERE id = $1 FOR UPDATE', [id]);
        if (rows.length === 0) throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Jadwal kirim tidak ditemukan');
        if (p.capacity !== undefined) {
          const {
            rows: [{ used }],
          } = await c.query(
            `SELECT COALESCE(SUM(oi.quantity * oi.capacity_units), 0)::int AS used
             FROM order_items oi JOIN orders o ON o.id = oi.order_id
             WHERE o.schedule_id = $1 AND o.status <> 'dibatalkan'`,
            [id],
          );
          if (p.capacity < used) {
            throw new ApiError(409, 'CAPACITY_BELOW_USED', `Kapasitas tidak boleh di bawah jumlah yang sudah dipesan (${used})`, { used });
          }
        }
        await c.query(
          `UPDATE delivery_schedules SET
             capacity = COALESCE($2, capacity),
             label = CASE WHEN $3::boolean THEN $4 ELSE label END,
             note = CASE WHEN $5::boolean THEN $6 ELSE note END,
             is_open = COALESCE($7, is_open)
           WHERE id = $1`,
          [id, p.capacity ?? null, 'label' in p, p.label ?? null, 'note' in p, p.note ?? null, p.is_open ?? null],
        );
      });
      const { rows } = await db.query(`${SCHEDULE_SELECT} WHERE s.id = $1 GROUP BY s.id`, [id]);
      res.json({ data: decorateSchedule(rows[0]) });
    }),
  );

  r.delete(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      try {
        const { rowCount } = await db.query('DELETE FROM delivery_schedules WHERE id = $1', [id]);
        if (rowCount === 0) throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Jadwal kirim tidak ditemukan');
        res.status(204).end();
      } catch (err) {
        if (err?.code === '23503') {
          throw new ApiError(409, 'SCHEDULE_HAS_ORDERS', 'Jadwal sudah memiliki pesanan. Tutup jadwal ini saja.');
        }
        throw err;
      }
    }),
  );

  return r;
}
