import { Router } from 'express';
import { ah } from '../lib/errors.js';
import { today, monthRange } from '../lib/clock.js';
import { SCHEDULE_SELECT, decorateSchedule } from './schedules.js';
import { revenueSummary } from './revenue.js';
import { listIngredients } from './ingredients.js';
import { costDataGaps } from '../lib/costs.js';

export default function dashboardRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (req, res) => {
      const todayIso = today();
      const { from, to } = monthRange(todayIso);

      const { rows: statusRows } = await db.query(
        `SELECT status, COUNT(*)::int AS count FROM orders GROUP BY status`,
      );
      const ordersByStatus = Object.fromEntries(statusRows.map((s) => [s.status, s.count]));

      const { rows: upcomingRows } = await db.query(
        `${SCHEDULE_SELECT} WHERE s.delivery_date >= $1 GROUP BY s.id ORDER BY s.delivery_date LIMIT 6`,
        [todayIso],
      );
      const upcoming = upcomingRows.map((row) => decorateSchedule(row, todayIso));
      // Jadwal yang sudah masuk waktu persiapan (H-2) dan memiliki pesanan.
      const prepAlerts = upcoming.filter((s) => s.order_count > 0 && (s.prep_status === 'hari_ini' || s.prep_status === 'berjalan'));

      const isOwner = req.user?.role === 'owner';
      const revenue = await revenueSummary(db, from, to, { includePayroll: isOwner });
      const lowStock = (await listIngredients(db)).filter((i) => i.is_active && i.is_low);

      res.json({
        data: {
          today: todayIso,
          orders_by_status: ordersByStatus,
          active_orders: (ordersByStatus.menunggu ?? 0) + (ordersByStatus.terkonfirmasi ?? 0) + (ordersByStatus.diproduksi ?? 0) + (ordersByStatus.dikirim ?? 0),
          upcoming_schedules: upcoming,
          prep_alerts: prepAlerts,
          month_revenue: {
            period: revenue.period,
            estimated_revenue: revenue.estimated_revenue,
            order_count: revenue.order_count,
            pending_count: revenue.excluded.menunggu.count,
            material_cost: revenue.material_cost,
            gross_profit: revenue.gross_profit,
            gross_margin_pct: revenue.gross_margin_pct,
            cost_complete: revenue.cost_coverage.complete,
            uncosted_share_pct: revenue.cost_coverage.uncosted_share_pct,
            purchases_total: revenue.purchases.total,
            // Data gaji dan laba bersih hanya untuk owner.
            ...(isOwner
              ? {
                  payroll_cost: revenue.payroll.cost,
                  net_profit: revenue.net_profit,
                  net_margin_pct: revenue.net_margin_pct,
                  payroll_gaps: revenue.payroll.gaps,
                }
              : {}),
          },
          cost_gaps: await costDataGaps(db),
          low_stock: lowStock,
        },
      });
    }),
  );

  return r;
}
