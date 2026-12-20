// Pintu masuk Vercel (api/index.js): harus mengekspor penangan permintaan yang berfungsi tanpa app.listen dan tanpa migrasi saat start.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createPool, makeDb } from '../src/db.js';

const url = process.env.TEST_DATABASE_URL;
if (!url || !/test/i.test(new URL(url).pathname)) {
  throw new Error('Set TEST_DATABASE_URL ke database khusus pengujian (nama database harus mengandung "test").');
}
// Harus diisi sebelum modul konfigurasi dimuat (dibaca saat impor), jadi migrate.js dan api/index.js diimpor dinamis di bawah.
process.env.DATABASE_URL = url;
process.env.JWT_SECRET = 'rahasia-uji-vercel';

let entry;
let server;
let base;

before(async () => {
  const { migrate } = await import('../src/migrate.js');
  const db = makeDb(createPool(url));
  await migrate(db);
  await db.end();
  entry = await import('../api/index.js');
  server = await new Promise((resolve) => {
    const s = http.createServer(entry.default);
    s.listen(0, '127.0.0.1', () => resolve(s));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
  await entry.pool.end();
});

describe('Pintu masuk Vercel', () => {
  it('mengekspor aplikasi sebagai export default dan menjawab /api/health tanpa app.listen', async () => {
    assert.equal(typeof entry.default, 'function');
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  });

  it('rute dilindungi, galat berformat JSON, dan database terjangkau lewat pool', async () => {
    const noToken = await fetch(`${base}/api/orders`);
    assert.equal(noToken.status, 401);

    const missing = await fetch(`${base}/api/tidak-ada`);
    assert.equal(missing.status, 404);
    assert.equal((await missing.json()).error.code, 'NOT_FOUND');

    // Menyentuh tabel users lewat pool milik pintu masuk ini.
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'tidak-ada', password: 'salah' }),
    });
    assert.equal(login.status, 401);
    assert.equal((await login.json()).error.code, 'INVALID_CREDENTIALS');
  });

  it('jumlah koneksi per instance dibatasi kecil untuk pooler serverless', () => {
    assert.equal(entry.pool.options.max, 5);
  });
});
