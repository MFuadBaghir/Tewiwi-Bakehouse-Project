import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError } from '../lib/errors.js';
import { parse, isoDate } from '../lib/validate.js';
import { monthRange, today } from '../lib/clock.js';
import { REVENUE_STATUSES } from '../lib/orders.js';
import { COST_REASON_LABEL, costReason, purchaseSummary, r1 } from '../lib/costs.js';
import { monthsBetween, payrollCost } from '../lib/payroll.js';

const querySchema = z.object({ from: isoDate('Tanggal awal').optional(), to: isoDate('Tanggal akhir').optional() });
const MAX_MONTHS = 36;

export const REVENUE_DEFINITION =
  'Estimasi omzet adalah jumlah nilai pesanan terkonfirmasi yang tidak dibatalkan pada periode tanggal kirim terpilih. ' +
  'Nilai pesanan = jumlah x harga satuan yang tersimpan pada pesanan. Angka ini bukan uang yang sudah diterima dan bukan laba.';

export const PROFIT_DEFINITION =
  'Biaya bahan = jumlah pesanan x biaya bahan per produk. Biaya per produk dihitung dari resep dan harga bahan yang berlaku pada tanggal kirim ' +
  '(harga belanja atau catatan harga terakhir sampai tanggal itu; bila belum ada, dipakai harga paling awal yang tercatat). ' +
  'Laba kotor = omzet dikurangi biaya bahan. ' +
  'Estimasi laba = laba kotor dikurangi gaji karyawan (total slip bulan yang tercakup, dibagi per hari bila rentang tidak sebulan penuh). ' +
  'Belum termasuk biaya lain seperti sewa, listrik, kemasan, dan ongkos kirim.';

// Satu baris per item pesanan pada rentang tanggal kirim, lengkap dengan biaya bahan per unit pada tanggal kirimnya.
// Semua ringkasan di bawah dihitung dari baris yang sama, jadi total per tanggal, per produk, dan per pesanan selalu sama.
const BASE = `WITH base AS (
  SELECT o.id AS order_id, o.code, o.customer_label, o.status, s.delivery_date,
         oi.product_id, oi.product_name, oi.quantity, oi.unit_price,
         pc.recipe_count, pc.unpriced_count, pc.unit_cost
  FROM orders o
  JOIN delivery_schedules s ON s.id = o.schedule_id
  JOIN order_items oi ON oi.order_id = o.id
  CROSS JOIN LATERAL product_cost_on(oi.product_id, s.delivery_date) pc
  WHERE s.delivery_date BETWEEN $1 AND $2
)`;

// includePayroll hanya true untuk akun owner: data gaji tidak boleh bocor lewat ringkasan laba.
export async function revenueSummary(db, from, to, { includePayroll = false } = {}) {
  const params = [from, to, REVENUE_STATUSES];

  const {
    rows: [totals],
  } = await db.query(
    `${BASE}
     SELECT COALESCE(SUM(unit_price * quantity) FILTER (WHERE status = ANY($3::text[])), 0)::int AS estimated_revenue,
            COALESCE(SUM(quantity * unit_cost) FILTER (WHERE status = ANY($3::text[])), 0)::float8 AS material_cost,
            COALESCE(SUM(unit_price * quantity) FILTER (WHERE status = ANY($3::text[]) AND (recipe_count = 0 OR unpriced_count > 0)), 0)::int AS uncosted_revenue,
            COUNT(DISTINCT order_id) FILTER (WHERE status = ANY($3::text[]))::int AS order_count,
            COUNT(DISTINCT order_id) FILTER (WHERE status = 'menunggu')::int AS pending_count,
            COALESCE(SUM(unit_price * quantity) FILTER (WHERE status = 'menunggu'), 0)::int AS pending_value,
            COUNT(DISTINCT order_id) FILTER (WHERE status = 'dibatalkan')::int AS cancelled_count,
            COALESCE(SUM(unit_price * quantity) FILTER (WHERE status = 'dibatalkan'), 0)::int AS cancelled_value
     FROM base`,
    params,
  );

  const { rows: byDate } = await db.query(
    `${BASE}
     SELECT delivery_date AS date,
            COUNT(DISTINCT order_id)::int AS orders,
            SUM(unit_price * quantity)::int AS value,
            SUM(quantity * unit_cost)::float8 AS material_cost
     FROM base WHERE status = ANY($3::text[])
     GROUP BY delivery_date ORDER BY delivery_date`,
    params,
  );

  const { rows: productRows } = await db.query(
    `${BASE}
     SELECT product_id, product_name, recipe_count, unpriced_count,
            SUM(quantity)::int AS quantity,
            SUM(unit_price * quantity)::int AS value,
            SUM(quantity * unit_cost)::float8 AS material_cost
     FROM base WHERE status = ANY($3::text[])
     GROUP BY product_id, product_name, recipe_count, unpriced_count
     ORDER BY value DESC, product_name`,
    params,
  );
  const byProduct = productRows.map(({ recipe_count: rc, unpriced_count: uc, ...p }) => {
    const reason = costReason({ recipe_count: rc, unpriced_count: uc });
    return { ...p, gross_profit: p.value - p.material_cost, cost_reason: reason };
  });

  const { rows: orderRows } = await db.query(
    `${BASE}
     SELECT order_id AS id, code, customer_label, status, delivery_date,
            SUM(unit_price * quantity)::int AS total_amount,
            SUM(quantity * unit_cost)::float8 AS material_cost,
            BOOL_AND(recipe_count > 0 AND unpriced_count = 0) AS cost_complete
     FROM base WHERE status = ANY($3::text[])
     GROUP BY order_id, code, customer_label, status, delivery_date ORDER BY delivery_date, order_id`,
    params,
  );
  const orders = orderRows.map((o) => ({ ...o, gross_profit: o.total_amount - o.material_cost }));

  const revenue = totals.estimated_revenue;
  const grossProfit = revenue - totals.material_cost;
  const incomplete = byProduct
    .filter((p) => p.cost_reason)
    .map((p) => ({ product_id: p.product_id, product_name: p.product_name, quantity: p.quantity, revenue: p.value, reason: p.cost_reason, reason_label: COST_REASON_LABEL[p.cost_reason] }));

  const result = {
    period: { from, to },
    estimated_revenue: revenue,
    order_count: totals.order_count,
    average_order_value: totals.order_count ? Math.round(revenue / totals.order_count) : 0,
    material_cost: totals.material_cost,
    gross_profit: grossProfit,
    gross_margin_pct: revenue > 0 ? r1((grossProfit / revenue) * 100) : null,
    cost_coverage: {
      complete: incomplete.length === 0,
      uncosted_revenue: totals.uncosted_revenue,
      uncosted_share_pct: revenue > 0 ? r1((totals.uncosted_revenue / revenue) * 100) : 0,
      incomplete_products: incomplete,
    },
    purchases: await purchaseSummary(db, from, to),
    excluded: {
      menunggu: { count: totals.pending_count, value: totals.pending_value },
      dibatalkan: { count: totals.cancelled_count, value: totals.cancelled_value },
    },
    by_date: byDate.map((d) => ({ ...d, gross_profit: d.value - d.material_cost })),
    by_product: byProduct,
    orders,
    counted_statuses: REVENUE_STATUSES,
    definition: REVENUE_DEFINITION,
    profit_definition: PROFIT_DEFINITION,
  };

  if (includePayroll) {
    const payroll = await payrollCost(db, from, to);
    const net = grossProfit - payroll.total;
    result.payroll = { cost: payroll.total, by_period: payroll.by_period, gaps: payroll.gaps };
    result.net_profit = net;
    result.net_margin_pct = revenue > 0 ? r1((net / revenue) * 100) : null;
  }
  return result;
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
      if (monthsBetween(from, to).length > MAX_MONTHS) {
        throw new ApiError(400, 'VALIDATION_ERROR', `Rentang tanggal maksimal ${MAX_MONTHS} bulan`);
      }
      res.json({ data: await revenueSummary(db, from, to, { includePayroll: req.user?.role === 'owner' }) });
    }),
  );

  return r;
}
