import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from './config.js';
import { createPool, makeDb } from './db.js';

const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sql', 'schema.sql');

export async function migrate(db) {
  const sql = await readFile(schemaPath, 'utf8');
  await db.query(sql);
}

// Dijalankan langsung: npm run migrate
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const db = makeDb(createPool(config.databaseUrl));
  try {
    await migrate(db);
    console.log('Skema database siap.');
  } finally {
    await db.end();
  }
}
