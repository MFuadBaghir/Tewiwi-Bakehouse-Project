import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError } from '../lib/errors.js';
import { parse, isoDate } from '../lib/validate.js';
import { prepInfo, today } from '../lib/clock.js';
import { SCHEDULE_SELECT, decorateSchedule } from './schedules.js';
import { recordScheduleUsage, scheduleNeeds } from '../lib/costs.js';

const querySchema = z.object({ date: isoDate('Tanggal kirim') });

const NO_NEEDS = { ingredients: [], material_cost: 0, incomplete_products: [], cost_complete: true, has_pending_usage: false };

async function loadSchedule(db, date) {
  const {
    rows: [row],
  } = await db.query(`${SCHEDULE_SELECT} WHERE s.delivery_date = $1 GROUP BY s.id`, [date]);
  return row;
}

// Rekap produksi satu tanggal kirim: jumlah tiap produk dari pesanan yang tidak dibatalkan,
// kebutuhan bahan dari resep (dibandingkan dengan stok), dan perkiraan biaya bahan.
export async function productionRecap(db, date) {
  const prep = prepInfo(date, today());
  const scheduleRow = await loadSchedule(db, date);
  if (!scheduleRow) {
    return { date, schedule: null, ...prep, total_quantity: 0, total_units: 0, items: [], orders: [], needs: NO_NEEDS };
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
  return {
    date,
    schedule: decorateSchedule(scheduleRow),
    ...prep,
    total_quantity: items.reduce((s, i) => s + i.quantity, 0),
    total_units: items.reduce((s, i) => s + i.units, 0),
    items,
    orders,
    needs: await scheduleNeeds(db, scheduleRow.id),
  };
}

export default function productionRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (req, res) => {
      const { date } = parse(querySchema, req.query);
      res.json({ data: await productionRecap(db, date) });
    }),
  );

  // Mencatat pemakaian bahan hasil rekap tanggal ini ke stok. Hanya selisih yang belum tercatat, jadi aman ditekan berulang.
  r.post(
    '/consume',
    ah(async (req, res) => {
      const { date } = parse(querySchema, req.body);
      const schedule = await loadSchedule(db, date);
      if (!schedule) throw new ApiError(404, 'SCHEDULE_NOT_FOUND', 'Belum ada jadwal kirim pada tanggal ini');
      const recorded = await recordScheduleUsage(db, { scheduleId: schedule.id, deliveryDate: date, userId: req.user?.id });
      res.status(201).json({ data: { recorded, recap: await productionRecap(db, date) } });
    }),
  );

  return r;
}
