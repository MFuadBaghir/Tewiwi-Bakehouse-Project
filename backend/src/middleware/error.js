import { ApiError } from '../lib/errors.js';

export function notFound(_req, _res, next) {
  next(new ApiError(404, 'NOT_FOUND', 'Alamat API tidak ditemukan'));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  if (err instanceof ApiError) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, ...(err.details !== undefined ? { details: err.details } : {}) },
    });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: { code: 'INVALID_JSON', message: 'Isi permintaan bukan JSON yang valid' } });
  }
  console.error(err);
  return res.status(500).json({ error: { code: 'INTERNAL', message: 'Terjadi kesalahan pada server' } });
}
