import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError, mapDbError } from '../lib/errors.js';
import { parse, parseId, text, optionalText, nonNegInt, isoDate } from '../lib/validate.js';
import { today } from '../lib/clock.js';
import { PAY_TYPES, MAX_AMOUNT } from '../lib/payroll.js';

const amount = (name) => nonNegInt(name).max(MAX_AMOUNT, `${name} terlalu besar`);
const payType = z.enum(PAY_TYPES, { errorMap: () => ({ message: 'Jenis gaji harus bulanan atau harian' }) });
const active = z.boolean({ invalid_type_error: 'Status aktif tidak valid' });

const createSchema = z.object({
  name: text('Nama karyawan', { max: 80 }),
  position: text('Jabatan', { max: 60 }).default('Staf'),
  pay_type: payType,
  pay_rate: amount('Nominal gaji'),
  joined_on: isoDate('Tanggal masuk').optional(),
  ended_on: isoDate('Tanggal berhenti').nullish(),
  note: optionalText('Catatan', { max: 300 }).optional(),
  is_active: active.default(true),
});
const updateSchema = z.object({
  name: text('Nama karyawan', { max: 80 }).optional(),
  position: text('Jabatan', { max: 60 }).optional(),
  pay_type: payType.optional(),
  pay_rate: amount('Nominal gaji').optional(),
  joined_on: isoDate('Tanggal masuk').optional(),
  ended_on: isoDate('Tanggal berhenti').nullish(),
  note: optionalText('Catatan', { max: 300 }).optional(),
  is_active: active.optional(),
});

const SELECT = `SELECT e.id, e.name, e.position, e.pay_type, e.pay_rate, e.joined_on, e.ended_on, e.note, e.is_active, e.created_at, e.updated_at,
  (SELECT COUNT(*)::int FROM payroll_entries p WHERE p.employee_id = e.id) AS payroll_count
  FROM employees e`;

const DUPLICATE = 'Nama karyawan sudah dipakai. Tambahkan inisial atau jabatan untuk membedakan.';

function assertDates(joined_on, ended_on) {
  if (ended_on && ended_on < joined_on) {
    throw new ApiError(400, 'VALIDATION_ERROR', 'Tanggal berhenti tidak boleh sebelum tanggal masuk');
  }
}

export default function employeesRouter({ db }) {
  const r = Router();

  r.get(
    '/',
    ah(async (req, res) => {
      const where = req.query.active === 'true' ? 'WHERE e.is_active' : req.query.active === 'false' ? 'WHERE NOT e.is_active' : '';
      const { rows } = await db.query(`${SELECT} ${where} ORDER BY e.is_active DESC, e.name`);
      res.json({ data: rows });
    }),
  );

  r.post(
    '/',
    ah(async (req, res) => {
      const p = parse(createSchema, req.body);
      const joined = p.joined_on ?? today();
      assertDates(joined, p.ended_on);
      try {
        const {
          rows: [row],
        } = await db.query(
          `INSERT INTO employees (name, position, pay_type, pay_rate, joined_on, ended_on, note, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [p.name, p.position, p.pay_type, p.pay_rate, joined, p.ended_on ?? null, p.note ?? null, p.is_active],
        );
        const {
          rows: [created],
        } = await db.query(`${SELECT} WHERE e.id = $1`, [row.id]);
        res.status(201).json({ data: created });
      } catch (err) {
        throw mapDbError(err, DUPLICATE);
      }
    }),
  );

  r.put(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      const p = parse(updateSchema, req.body);
      const {
        rows: [current],
      } = await db.query('SELECT * FROM employees WHERE id = $1', [id]);
      if (!current) throw new ApiError(404, 'EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
      const next = {
        name: p.name ?? current.name,
        position: p.position ?? current.position,
        pay_type: p.pay_type ?? current.pay_type,
        pay_rate: p.pay_rate ?? current.pay_rate,
        joined_on: p.joined_on ?? current.joined_on,
        ended_on: 'ended_on' in p ? p.ended_on ?? null : current.ended_on,
        note: 'note' in p ? p.note ?? null : current.note,
        is_active: p.is_active ?? current.is_active,
      };
      assertDates(next.joined_on, next.ended_on);
      try {
        await db.query(
          `UPDATE employees SET name = $2, position = $3, pay_type = $4, pay_rate = $5, joined_on = $6,
             ended_on = $7, note = $8, is_active = $9, updated_at = now() WHERE id = $1`,
          [id, next.name, next.position, next.pay_type, next.pay_rate, next.joined_on, next.ended_on, next.note, next.is_active],
        );
      } catch (err) {
        throw mapDbError(err, DUPLICATE);
      }
      const {
        rows: [updated],
      } = await db.query(`${SELECT} WHERE e.id = $1`, [id]);
      res.json({ data: updated });
    }),
  );

  r.delete(
    '/:id',
    ah(async (req, res) => {
      const id = parseId(req.params.id);
      try {
        const { rowCount } = await db.query('DELETE FROM employees WHERE id = $1', [id]);
        if (rowCount === 0) throw new ApiError(404, 'EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan');
        res.status(204).end();
      } catch (err) {
        if (err?.code === '23503') throw new ApiError(409, 'IN_USE', 'Karyawan sudah punya riwayat gaji, nonaktifkan saja agar riwayatnya tetap tersimpan');
        throw err;
      }
    }),
  );

  return r;
}
