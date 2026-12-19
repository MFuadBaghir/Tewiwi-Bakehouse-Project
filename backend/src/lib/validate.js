import { z } from 'zod';
import { ApiError } from './errors.js';
import { isValidIsoDate } from './clock.js';

const req = (name) => ({
  required_error: `${name} wajib diisi`,
  invalid_type_error: `${name} tidak valid`,
});

export const text = (name, { max = 200 } = {}) =>
  z.string(req(name)).trim().min(1, `${name} wajib diisi`).max(max, `${name} terlalu panjang (maksimal ${max} karakter)`);

export const optionalText = (name, { max = 500 } = {}) =>
  z
    .string(req(name))
    .trim()
    .max(max, `${name} terlalu panjang (maksimal ${max} karakter)`)
    .nullish()
    .transform((v) => (v ? v : null));

export const posInt = (name) =>
  z
    .number({ ...req(name), invalid_type_error: `${name} harus berupa angka` })
    .int(`${name} harus bilangan bulat`)
    .positive(`${name} harus lebih dari 0`);

export const nonNegInt = (name) =>
  z
    .number({ ...req(name), invalid_type_error: `${name} harus berupa angka` })
    .int(`${name} harus bilangan bulat`)
    .min(0, `${name} tidak boleh negatif`);

export const posNumber = (name) =>
  z
    .number({ ...req(name), invalid_type_error: `${name} harus berupa angka` })
    .positive(`${name} harus lebih dari 0`)
    .max(1_000_000_000, `${name} terlalu besar`);

export const nonNegNumber = (name) =>
  z
    .number({ ...req(name), invalid_type_error: `${name} harus berupa angka` })
    .min(0, `${name} tidak boleh negatif`)
    .max(1_000_000_000, `${name} terlalu besar`);

export const isoDate = (name) =>
  z.string(req(name)).refine(isValidIsoDate, `${name} harus berformat YYYY-MM-DD dan berupa tanggal yang valid`);

export const idParam = z.coerce.number().int().positive();

export const CHANNELS = ['tally', 'whatsapp', 'lainnya'];
export const ORDER_STATUSES = ['menunggu', 'terkonfirmasi', 'diproduksi', 'dikirim', 'selesai', 'dibatalkan'];
export const MOVEMENT_TYPES = ['masuk', 'keluar', 'digunakan', 'terbuang'];

// Parse + ubah kegagalan zod menjadi ApiError 400 dengan daftar kolom bermasalah.
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const details = result.error.issues.map((i) => ({
    field: i.path.join('.') || '(body)',
    message: i.message,
  }));
  throw new ApiError(400, 'VALIDATION_ERROR', details[0].message, details);
}

export function parseId(value, name = 'ID') {
  const r = idParam.safeParse(value);
  if (!r.success) throw new ApiError(400, 'VALIDATION_ERROR', `${name} tidak valid`);
  return r.data;
}
