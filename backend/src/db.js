import pg from 'pg';

// DATE dikembalikan apa adanya (YYYY-MM-DD) agar tidak bergeser oleh zona waktu.
pg.types.setTypeParser(1082, (v) => v);
// NUMERIC dan BIGINT dikembalikan sebagai angka JavaScript.
pg.types.setTypeParser(1700, (v) => Number(v));
pg.types.setTypeParser(20, (v) => Number(v));

export function createPool(connectionString) {
  return new pg.Pool({ connectionString });
}

// Pembungkus kecil: query biasa dan transaksi.
export function makeDb(pool) {
  return {
    pool,
    query: (text, params) => pool.query(text, params),
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
    end: () => pool.end(),
  };
}
