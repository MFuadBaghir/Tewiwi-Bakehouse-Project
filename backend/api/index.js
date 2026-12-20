// Pintu masuk untuk Vercel (fungsi serverless). Aplikasi Express-nya sama persis dengan yang dijalankan src/server.js,
// tetapi tanpa app.listen dan tanpa migrasi saat start. Buat atau perbarui tabel sekali dari laptop (npm run migrate atau npm run seed).
// Vercel memakai export default sebagai penangan permintaan.
import { config } from '../src/config.js';
import { createPool, makeDb } from '../src/db.js';
import { createApp } from '../src/app.js';

// Satu pool per instance fungsi. Dengan pooler Supabase (mode transaksi), beberapa koneksi per instance sudah cukup.
export const pool = createPool(config.databaseUrl, { max: Number(process.env.DB_POOL_MAX ?? 5) });

export default createApp({ db: makeDb(pool), config });
