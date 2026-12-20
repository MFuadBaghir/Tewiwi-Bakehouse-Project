import 'dotenv/config';
import { resolveLlmConfig } from './lib/llm.js';

const nodeEnv = process.env.NODE_ENV ?? 'development';

export const config = {
  nodeEnv,
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/tewiwi',
  jwtSecret: process.env.JWT_SECRET ?? 'dev-only-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '12h',
  corsOrigins: (process.env.CORS_ORIGIN ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  timezone: process.env.APP_TIMEZONE ?? 'Asia/Jakarta',
  seedPassword: process.env.SEED_PASSWORD ?? 'tewiwi-demo',
  // Chatbot Kak Wiwi. Penyedia bebas selama kompatibel dengan API OpenAI; bawaannya Groq (paket gratis).
  // Kunci API hanya dibaca di backend dan tidak pernah dikirim ke frontend.
  llm: resolveLlmConfig(process.env),
};

if (nodeEnv === 'production' && config.jwtSecret === 'dev-only-secret-change-me') {
  throw new Error('JWT_SECRET wajib diisi di lingkungan production.');
}
