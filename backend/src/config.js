import 'dotenv/config';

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
  // Chatbot "Tanya Data". Penyedia bebas selama kompatibel dengan API OpenAI; bawaannya Groq (paket gratis).
  // Kunci API hanya dibaca di backend dan tidak pernah dikirim ke frontend.
  llm: {
    apiKey: (process.env.LLM_API_KEY ?? process.env.GROQ_API_KEY ?? '').trim(),
    baseUrl: (process.env.LLM_BASE_URL ?? 'https://api.groq.com/openai/v1').trim().replace(/\/+$/, ''),
    model: (process.env.LLM_MODEL ?? 'llama-3.3-70b-versatile').trim(),
    timeoutMs: Number(process.env.LLM_TIMEOUT_MS ?? 25000),
    maxOutputTokens: Number(process.env.LLM_MAX_TOKENS ?? 700),
    perMinute: Number(process.env.CHAT_PER_MINUTE ?? 5),
    perDay: Number(process.env.CHAT_PER_DAY ?? 40),
    // Data gaji dan laba bersih tidak dikirim ke penyedia model kecuali owner mengaktifkannya sendiri.
    includePayroll: (process.env.CHAT_INCLUDE_PAYROLL ?? 'false').toLowerCase() === 'true',
  },
};

if (nodeEnv === 'production' && config.jwtSecret === 'dev-only-secret-change-me') {
  throw new Error('JWT_SECRET wajib diisi di lingkungan production.');
}
