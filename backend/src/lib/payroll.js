import { z } from 'zod';
import { ApiError } from './errors.js';
import { monthRange, today } from './clock.js';

export const PAY_TYPES = ['bulanan', 'harian'];
export const MAX_AMOUNT = 100_000_000;

export const isValidPeriod = (p) => typeof p === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
export const currentPeriod = () => today().slice(0, 7);
export const periodRange = (period) => monthRange(`${period}-01`);
export const daysInPeriod = (period) => Number(periodRange(period).to.slice(8));

export const periodSchema = (name = 'Periode') =>
  z.string({ required_error: `${name} wajib diisi`, invalid_type_error: `${name} tidak valid` }).refine(isValidPeriod, `${name} harus berformat YYYY-MM`);

export const ENTRY_COLUMNS =
  'id, employee_id, period, employee_name, position, pay_type, pay_rate, days_worked, allowance, bonus, deduction, note, status, paid_on, created_at, updated_at';

// Total selalu dihitung dari komponennya. Bulanan: gaji tetap. Harian: upah x hari kerja.
export function computeEntry(row) {
  const base = row.pay_type === 'harian' ? row.pay_rate * row.days_worked : row.pay_rate;
  const gross = base + row.allowance + row.bonus;
  return { ...row, base_amount: base, gross_amount: gross, net_amount: gross - row.deduction };
}

// Karyawan yang berhak mendapat slip pada periode: aktif, sudah masuk, dan belum berhenti sebelum periode.
const ELIGIBLE = `e.is_active AND e.joined_on <= $3 AND (e.ended_on IS NULL OR e.ended_on >= $2)`;

export async function generatePayroll(db, period) {
  const { from, to } = periodRange(period);
  const { rows } = await db.query(
    `INSERT INTO payroll_entries (employee_id, period, employee_name, position, pay_type, pay_rate)
     SELECT e.id, $1, e.name, e.position, e.pay_type, e.pay_rate FROM employees e
     WHERE ${ELIGIBLE}
     ON CONFLICT (employee_id, period) DO NOTHING
     RETURNING id`,
    [period, from, to],
  );
  return rows.length;
}

export async function missingEntries(db, period) {
  const { from, to } = periodRange(period);
  const { rows } = await db.query(
    `SELECT e.id, e.name, e.position, e.pay_type, e.pay_rate FROM employees e
     WHERE ${ELIGIBLE}
       AND NOT EXISTS (SELECT 1 FROM payroll_entries p WHERE p.employee_id = e.id AND p.period = $1)
     ORDER BY e.name`,
    [period, from, to],
  );
  return rows;
}

export function assertNotFuturePeriod(period) {
  if (period > currentPeriod()) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Slip gaji hanya bisa dibuat untuk bulan berjalan atau bulan sebelumnya');
  }
}

// Validasi nilai akhir sebuah slip setelah diubah.
export function assertEntryValid(entry) {
  if (entry.days_worked > daysInPeriod(entry.period)) {
    throw new ApiError(400, 'VALIDATION_ERROR', `Hari kerja tidak boleh lebih dari ${daysInPeriod(entry.period)} hari pada bulan ini`);
  }
  const { net_amount } = computeEntry(entry);
  if (net_amount < 0) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Potongan melebihi total pendapatan');
  }
}

export function summarize(entries) {
  const list = entries.map(computeEntry);
  const sum = (arr) => arr.reduce((s, e) => s + e.net_amount, 0);
  const paid = list.filter((e) => e.status === 'dibayar');
  const draft = list.filter((e) => e.status === 'draft');
  return {
    count: list.length,
    paid_count: paid.length,
    draft_count: draft.length,
    total_net: sum(list),
    paid_total: sum(paid),
    unpaid_total: sum(draft),
    total_allowance: list.reduce((s, e) => s + e.allowance, 0),
    total_bonus: list.reduce((s, e) => s + e.bonus, 0),
    total_deduction: list.reduce((s, e) => s + e.deduction, 0),
  };
}
