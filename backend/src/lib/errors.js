export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

// Membungkus handler async agar error masuk ke middleware error Express.
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Pelanggaran unique atau foreign key dari PostgreSQL menjadi pesan yang jelas.
export function mapDbError(err, uniqueMessage) {
  if (err?.code === '23505') return new ApiError(409, 'DUPLICATE', uniqueMessage ?? 'Data dengan nilai yang sama sudah ada');
  if (err?.code === '23503') return new ApiError(409, 'IN_USE', 'Data masih dipakai oleh data lain');
  return err;
}
