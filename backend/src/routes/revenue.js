import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError } from '../lib/errors.js';
import { parse, isoDate } from '../lib/validate.js';
import { monthRange, today } from '../lib/clock.js';
import { REVENUE_STATUSES } from '../lib/orders.js';

const querySchema = z.object({ from: isoDate('Tanggal awal').optional(), to: isoDate('Tanggal akhir').optional() });

export const REVENUE_DEFINITION =
  'Estimasi omzet adalah jumlah nilai pesanan terkonfirmasi yang tidak dibatalkan pada periode tanggal kirim terpilih. ' +
  'Nilai pesanan = jumlah x harga satuan yang tersimpan pada pesanan. Angka ini bukan uang yang sudah diterima dan bukan laba.';

export async function revenueSummary(db, from, to) {
  const params = [from, to, REVENUE_STATUSES];
  const base = `FROM orders o
    JOIN delivery_schedules s ON s.id = o.schedule_id
    JOIN order_items oi ON oi.order_id = o.id
    WHERE s.delivery_date BETWEEN $1 AND $2`;

  const {
    rows: [totals],
  } = await db.query(
    `SELECT COALESCE(SUM(oi.unit_price * oi.quantity) FILTER (WHERE o.status = ANY($3::text[])), 0)::int AS estimated_revenue,
            COUNT(DISTINCT o.id) FILTER (WHERE o.status = ANY($3::text[]))::int AS order_count,
            COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'menunggu')::int AS pending_count,
            COALESCE(SUM(oi.unit_price * oi.quantity) FILTER (WHERE o.status = 'menunggu'), 0)::int AS pending_value,
            COUNT(DISTINCT o.id) FILTER (WHERE o.status = 'dibatalkan')::int AS cancelled_count,
            COALESCE(SUM(oi.unit_price * oi.quantity) FILTER (WHERE o.status = 'dibatalkan'), 0)::int AS cancelled_value
     ${base}`,
    params,
  );

  const { rows: byDate } = await db.query(
    `SELECT s.delivery_date AS date,
            COUNT(DISTINCT o.id)::int AS orders,
            SUM(oi.unit_price * oi.quantity)::int AS value
     ${base} AND o.status = ANY($3::text[])
     GROUP BY s.delivery_date ORDER BY s.delivery_date`,
    params,
  );

  const { rows: byProduct } = await db.query(
    `SELECT oi.product_name, SUM(oi.quantity)::int AS quantity, SUM(oi.unit_price * oi.quantity)::int AS value
     ${base} AND o.status = ANY($3::text[])
     GROUP BY oi.product_name ORDER BY value DESC, oi.product_name`,
    params,
  );

  const { rows: orders } = await db.query(
    `SELECT o.id, o.code, o.customer_label, o.status, s.delivery_date,
            SUM(oi.unit_price * oi.quantity)::int AS total_amount
     ${base} AND o.status = ANY($3::text[])
     GROUP BY o.id, s.delivery_date ORDER BY s.delivery_date, o.id`,
    params,
  );

  return {
    period: { from, to },
    estimated_revenue: totals.estimated_revenue,
    order_count: totals.order_count,
    average_order_value: totals.order_count ? Math.round(totals.estimated_revenue / totals.order_count) : 0,
    excluded: {
      menunggu: { count: totals.pending_count, value: totals.pending_value },
      dibatalkan: { count: totals.cancelled_count, value: totals.cancelled_value },
    },
    by_date: byDate,
    by_product: byProduct,
    orders,
    counted_statuses: REVENUE_STATUSES,
    definition: REVENUE_DEFINITION,
  };
}

export default function revenueRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (req, res) => {
      const q = parse(querySchema, req.query);
      const range = monthRange(today());
      const from = q.from ?? range.from;
      const to = q.to ?? range.to;
      if (from > to) throw new ApiError(400, 'VALIDATION_ERROR', 'Tanggal awal tidak boleh setelah tanggal akhir');
      res.json({ data: await revenueSummary(db, from, to) });
    }),
  );

  return r;
}
