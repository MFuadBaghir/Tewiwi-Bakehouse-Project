import { Router } from 'express';
import { z } from 'zod';
import { ah } from '../lib/errors.js';
import { parse, isoDate } from '../lib/validate.js';
import { prepInfo, today } from '../lib/clock.js';
import { SCHEDULE_SELECT, decorateSchedule } from './schedules.js';

const querySchema = z.object({ date: isoDate('Tanggal kirim') });

export default function productionRouter({ db }) {
  const r = Router();

  // Rekap produksi per tanggal kirim: jumlah tiap produk dari pesanan yang tidak dibatalkan.
  r.get(
    '/',
    ah(async (req, res) => {
      const { date } = parse(querySchema, req.query);
      const prep = prepInfo(date, today());
      const {
        rows: [scheduleRow],
      } = await db.query(`${SCHEDULE_SELECT} WHERE s.delivery_date = $1 GROUP BY s.id`, [date]);

      if (!scheduleRow) {
        return res.json({ data: { date, schedule: null, ...prep, total_quantity: 0, total_units: 0, items: [], orders: [] } });
      }

      const { rows: items } = await db.query(
        `SELECT oi.product_id, oi.product_name,
                SUM(oi.quantity)::int AS quantity,
                COALESCE(SUM(oi.quantity) FILTER (WHERE o.status = 'menunggu'), 0)::int AS quantity_unconfirmed,
                SUM(oi.quantity * oi.capacity_units)::int AS units,
                COUNT(DISTINCT o.id)::int AS order_count
         FROM orders o JOIN order_items oi ON oi.order_id = o.id
         WHERE o.schedule_id = $1 AND o.status <> 'dibatalkan'
         GROUP BY oi.product_id, oi.product_name
         ORDER BY oi.product_name`,
        [scheduleRow.id],
      );
      const { rows: orders } = await db.query(
        `SELECT id, code, customer_label, status FROM orders
         WHERE schedule_id = $1 AND status <> 'dibatalkan' ORDER BY id`,
        [scheduleRow.id],
      );
      res.json({
        data: {
          date,
          schedule: decorateSchedule(scheduleRow),
          ...prep,
          total_quantity: items.reduce((s, i) => s + i.quantity, 0),
          total_units: items.reduce((s, i) => s + i.units, 0),
          items,
          orders,
        },
      });
    }),
  );

  return r;
}
