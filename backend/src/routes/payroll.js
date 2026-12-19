import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError } from '../lib/errors.js';
import { parse, parseId, optionalText, nonNegInt, isoDate } from '../lib/validate.js';
import { today } from '../lib/clock.js';
import { revenueSummary } from './revenue.js';
import {
  ENTRY_COLUMNS,
  MAX_AMOUNT,
  assertEntryValid,
  assertNotFuturePeriod,
  computeEntry,
  currentPeriod,
  generatePayroll,
  missingEntries,
  periodRange,
  periodSchema,
  summarize,
} from '../lib/payroll.js';

const amount = (name) => nonNegInt(name).max(MAX_AMOUNT, `${name} terlalu besar`);

const updateSchema = z.object({
  days_worked: nonNegInt('Hari kerja').max(31, 'Hari kerja tidak boleh lebih dari 31').optional(),
  allowance: amount('Tunjangan').optional(),
  bonus: amount('Bonus atau komisi').optional(),
  deduction: amount('Potongan').optional(),
  note: optionalText('Catatan', { max: 300 }).optional(),
});
const periodBody = z.object({ period: periodSchema() });
const payBody = z.object({ paid_on: isoDate('Tanggal pembayaran').optional() });
const payAllBody = z.object({ period: periodSchema(), paid_on: isoDate('Tanggal pembayaran').optional() });

function resolvePaidOn(paidOn) {
  const date = paidOn ?? today();
  if (date > today()) throw new ApiError(400, 'VALIDATION_ERROR', 'Tanggal pembayaran tidak boleh di masa depan');
  return date;
}

const lockedError = () => new ApiError(409, 'PAYROLL_LOCKED', 'Slip yang sudah dibayar tidak bisa diubah. Buka kembali slip tersebut bila ada yang perlu dikoreksi.');

export default function payrollRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (req, res) => {
      const { period = currentPeriod() } = parse(z.object({ period: periodSchema().optional() }), req.query);
      const { rows } = await db.query(`SELECT ${ENTRY_COLUMNS} FROM payroll_entries WHERE period = $1 ORDER BY employee_name`, [period]);
      const entries = rows.map(computeEntry);
      const summary = summarize(rows);
      const { from, to } = periodRange(period);
      const rev = await revenueSummary(db, from, to, { includePayroll: true });
      const { estimated_revenue } = rev;
      res.json({
        data: {
          period,
          entries,
          missing: await missingEntries(db, period),
          summary: {
            ...summary,
            estimated_revenue,
            // Angka laba di sini sama dengan halaman omzet untuk bulan yang sama (gaji semua slip bulan ini sudah ikut dihitung).
            material_cost: rev.material_cost,
            gross_profit: rev.gross_profit,
            net_profit: rev.net_profit,
            net_margin_pct: rev.net_margin_pct,
            cost_complete: rev.cost_coverage.complete,
            // Perbandingan kasar saja: omzet adalah estimasi dari pesanan, bukan uang yang sudah diterima atau laba.
            payroll_ratio: estimated_revenue > 0 ? Math.round((summary.total_net / estimated_revenue) * 1000) / 10 : null,
          },
        },
      });
    }),
  );

  r.post(
    '/generate',
    ah(async (req, res) => {
      const { period } = parse(periodBody, req.body);
      assertNotFuturePeriod(period);
      const created = await generatePayroll(db, period);
      res.status(created > 0 ? 201 : 200).json({ data: { period, created } });
    }),
  );

  r.put(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const p = parse(updateSchema, req.body);
      const updated = await db.tx(async (tx) => {
        const {
          rows: [entry],
        } = await tx.query(`SELECT ${ENTRY_COLUMNS} FROM payroll_entries WHERE id = $1 FOR UPDATE`, [id]);
        if (!entry) throw new ApiError(404, 'PAYROLL_NOT_FOUND', 'Slip gaji tidak ditemukan');
        if (entry.status === 'dibayar') throw lockedError();
        const next = {
          ...entry,
          days_worked: p.days_worked ?? entry.days_worked,
          allowance: p.allowance ?? entry.allowance,
          bonus: p.bonus ?? entry.bonus,
          deduction: p.deduction ?? entry.deduction,
          note: 'note' in p ? p.note ?? null : entry.note,
        };
        assertEntryValid(next);
        const { rows } = await tx.query(
          `UPDATE payroll_entries SET days_worked = $2, allowance = $3, bonus = $4, deduction = $5, note = $6, updated_at = now()
           WHERE id = $1 RETURNING ${ENTRY_COLUMNS}`,
          [id, next.days_worked, next.allowance, next.bonus, next.deduction, next.note],
        );
        return rows[0];
      });
      res.json({ data: computeEntry(updated) });
    }),
  );

  r.post(
    '/:id/pay',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const { paid_on } = parse(payBody, req.body ?? {});
      const date = resolvePaidOn(paid_on);
      const paid = await db.tx(async (tx) => {
        const {
          rows: [entry],
        } = await tx.query(`SELECT ${ENTRY_COLUMNS} FROM payroll_entries WHERE id = $1 FOR UPDATE`, [id]);
        if (!entry) throw new ApiError(404, 'PAYROLL_NOT_FOUND', 'Slip gaji tidak ditemukan');
        if (entry.status === 'dibayar') throw new ApiError(409, 'ALREADY_PAID', 'Slip ini sudah ditandai dibayar');
        if (computeEntry(entry).net_amount <= 0) {
          throw new ApiError(409, 'PAYROLL_INCOMPLETE', 'Total gaji masih Rp0. Isi hari kerja atau komponen gaji dahulu.');
        }
        const { rows } = await tx.query(
          `UPDATE payroll_entries SET status = 'dibayar', paid_on = $2, updated_at = now() WHERE id = $1 RETURNING ${ENTRY_COLUMNS}`,
          [id, date],
        );
        return rows[0];
      });
      res.json({ data: computeEntry(paid) });
    }),
  );

  r.post(
    '/pay-all',
    ah(async (req, res) => {
      const { period, paid_on } = parse(payAllBody, req.body);
      const date = resolvePaidOn(paid_on);
      const result = await db.tx(async (tx) => {
        const { rows } = await tx.query(
          `SELECT ${ENTRY_COLUMNS} FROM payroll_entries WHERE period = $1 AND status = 'draft' ORDER BY id FOR UPDATE`,
          [period],
        );
        const payable = rows.filter((e) => computeEntry(e).net_amount > 0).map((e) => e.id);
        if (payable.length > 0) {
          await tx.query(`UPDATE payroll_entries SET status = 'dibayar', paid_on = $2, updated_at = now() WHERE id = ANY($1::int[])`, [payable, date]);
        }
        return { period, paid: payable.length, skipped: rows.length - payable.length };
      });
      res.json({ data: result });
    }),
  );

  r.post(
    '/:id/reopen',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const { rows } = await db.query(
        `UPDATE payroll_entries SET status = 'draft', paid_on = NULL, updated_at = now()
         WHERE id = $1 AND status = 'dibayar' RETURNING ${ENTRY_COLUMNS}`,
        [id],
      );
      if (rows.length === 0) {
        const { rowCount } = await db.query('SELECT 1 FROM payroll_entries WHERE id = $1', [id]);
        if (rowCount === 0) throw new ApiError(404, 'PAYROLL_NOT_FOUND', 'Slip gaji tidak ditemukan');
        throw new ApiError(409, 'NOT_PAID', 'Slip ini belum ditandai dibayar');
      }
      res.json({ data: computeEntry(rows[0]) });
    }),
  );

  r.delete(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const { rowCount } = await db.query(`DELETE FROM payroll_entries WHERE id = $1 AND status = 'draft'`, [id]);
      if (rowCount === 0) {
        const { rowCount: exists } = await db.query('SELECT 1 FROM payroll_entries WHERE id = $1', [id]);
        if (exists === 0) throw new ApiError(404, 'PAYROLL_NOT_FOUND', 'Slip gaji tidak ditemukan');
        throw lockedError();
      }
      res.status(204).end();
    }),
  );

  return r;
}
