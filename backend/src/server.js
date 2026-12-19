import { config } from './config.js';
import { createPool, makeDb } from './db.js';
import { migrate } from './migrate.js';
import { createApp } from './app.js';

const db = makeDb(createPool(config.databaseUrl));
await migrate(db);

const app = createApp({ db, config });
const server = app.listen(config.port, () => {
  console.log(`Tewiwi API berjalan di http://localhost:${config.port}`);
});

const shutdown = () => {
  server.close(() => db.end().then(() => process.exit(0)));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
