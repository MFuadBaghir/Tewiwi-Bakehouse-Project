// Klien tipis untuk API chat yang kompatibel dengan OpenAI (Groq, OpenRouter, dan lain-lain) dengan tool calling.
// Tanpa SDK: cukup fetch bawaan Node. Kunci API hanya dipakai di sini dan tidak pernah ikut ke pesan galat.

export class LlmError extends Error {
  // kind: not_configured | auth | rate_limit | timeout | network | bad_request | tool_use_failed | upstream
  constructor(kind, message, { status, retryAfterSec } = {}) {
    super(message);
    this.kind = kind;
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

// Model bawaan. Groq sudah mematikan llama-3.3-70b-versatile untuk paket gratis dan developer sejak 16 Agustus 2026
// (penggantinya yang direkomendasikan Groq: openai/gpt-oss-120b). Daftar model yang tersedia sering berubah,
// jadi nilai ini bisa diganti lewat LLM_MODEL tanpa mengubah kode.
export const DEFAULT_LLM_MODEL = 'openai/gpt-oss-120b';

const EFFORTS = new Set(['low', 'medium', 'high']);

// Fungsi murni (mudah diuji): membaca variabel lingkungan dan menghasilkan pengaturan chatbot.
export function resolveLlmConfig(env = {}) {
  const model = (env.LLM_MODEL ?? DEFAULT_LLM_MODEL).trim() || DEFAULT_LLM_MODEL;
  // Model penalar (gpt-oss) menghabiskan token untuk berpikir. Usaha "low" membuat jawaban lebih cepat dan hemat kuota.
  // Parameter ini hanya dikirim bila ada nilainya, karena model lain bisa menolaknya.
  const rawEffort = env.LLM_REASONING_EFFORT === undefined ? (model.startsWith('openai/gpt-oss') ? 'low' : '') : String(env.LLM_REASONING_EFFORT).trim().toLowerCase();
  return {
    apiKey: (env.LLM_API_KEY ?? env.GROQ_API_KEY ?? '').trim(),
    baseUrl: (env.LLM_BASE_URL ?? 'https://api.groq.com/openai/v1').trim().replace(/\/+$/, ''),
    model,
    reasoningEffort: EFFORTS.has(rawEffort) ? rawEffort : '',
    timeoutMs: Number(env.LLM_TIMEOUT_MS ?? 25000),
    maxOutputTokens: Number(env.LLM_MAX_TOKENS ?? 1000),
    perMinute: Number(env.CHAT_PER_MINUTE ?? 3),
    perDay: Number(env.CHAT_PER_DAY ?? 40),
    // Data gaji dan laba bersih tidak dikirim ke penyedia model kecuali owner mengaktifkannya sendiri.
    includePayroll: (env.CHAT_INCLUDE_PAYROLL ?? 'false').toLowerCase() === 'true',
  };
}

export const isConfigured = (llm) => Boolean(llm?.apiKey && llm?.baseUrl && llm?.model);

// Satu panggilan /chat/completions. Mengembalikan pesan assistant (content dan/atau tool_calls).
export async function chatCompletion(llm, { messages, tools, toolChoice = 'auto', fetchImpl = fetch }) {
  if (!isConfigured(llm)) throw new LlmError('not_configured', 'Chatbot belum dikonfigurasi');
  const body = {
    model: llm.model,
    messages,
    temperature: 0.2,
    max_tokens: llm.maxOutputTokens ?? 1000,
  };
  if (llm.reasoningEffort) body.reasoning_effort = llm.reasoningEffort;
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = toolChoice;
  }

  let res;
  try {
    res = await fetchImpl(`${llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(llm.timeoutMs ?? 25000),
    });
  } catch (err) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') throw new LlmError('timeout', 'Penyedia model terlalu lama menjawab');
    throw new LlmError('network', 'Tidak bisa menghubungi penyedia model');
  }

  const raw = await res.text().catch(() => '');
  let json = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const code = json?.error?.code ?? json?.error?.type ?? '';
    const retryAfter = Number(res.headers.get('retry-after'));
    const retryAfterSec = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : undefined;
    if (res.status === 401 || res.status === 403) throw new LlmError('auth', 'Kunci API ditolak', { status: res.status });
    if (res.status === 429) throw new LlmError('rate_limit', 'Batas pemakaian penyedia model tercapai', { status: 429, retryAfterSec });
    if (res.status === 400 && code === 'tool_use_failed') throw new LlmError('tool_use_failed', 'Model gagal menyusun pemanggilan fungsi', { status: 400 });
    if (res.status === 400 || res.status === 404 || res.status === 413 || res.status === 422) {
      // Pesan dari penyedia (misalnya nama model salah) berguna bagi pemasang, jadi disimpan tanpa kunci API.
      const detail = String(json?.error?.message ?? '').slice(0, 200);
      throw new LlmError('bad_request', detail || 'Permintaan ke penyedia model ditolak', { status: res.status });
    }
    throw new LlmError('upstream', 'Penyedia model sedang bermasalah', { status: res.status });
  }

  const msg = json?.choices?.[0]?.message;
  if (!msg) throw new LlmError('upstream', 'Jawaban penyedia model tidak dikenali', { status: res.status });
  return msg;
}

// Model tertentu (Qwen, dll) menyertakan proses berpikirnya di dalam <think>; jangan tampilkan ke pengguna.
export function cleanContent(text) {
  return String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

// Perintah aplikasi: tidak memakai tanda pisah panjang, panah, dan simbol "AI" lain pada teks yang tampil.
export function plainText(text) {
  return String(text ?? '')
    .replace(/\s*[\u2014\u2013]\s*/g, ' - ')
    .replace(/\s*[\u2192\u279C\u2794\u21D2]\s*/g, ' - ')
    .replace(/\u00D7/g, 'x')
    .replace(/\u2248/g, '~')
    .replace(/\u2026/g, '...')
    .replace(/[\u2022\u25CF\u25AA]/g, '-')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    // Emoji (dan penyambung/penanda variasinya) dibuang, karena aplikasi tidak memakai simbol semacam itu.
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

const MAX_TOOL_CALLS_PER_STEP = 4;
const MAX_TOOL_CALLS_TOTAL = 8;

// Alur tool calling: model minta fungsi, kita jalankan (hanya fungsi baca), hasilnya dikembalikan ke model,
// sampai model menjawab dengan teks. Dibatasi jumlah putaran agar kuota gratis tidak habis oleh satu pertanyaan.
export async function runToolConversation({ llm, system, messages, tools, executeTool, maxSteps = 4, fetchImpl }) {
  const convo = [{ role: 'system', content: system }, ...messages];
  const used = [];
  let totalCalls = 0;
  let retriedMalformed = false;

  for (let step = 0; step < maxSteps; step += 1) {
    let msg;
    try {
      msg = await chatCompletion(llm, { messages: convo, tools, fetchImpl });
    } catch (err) {
      // Model kadang menyusun pemanggilan fungsi yang rusak (tool_use_failed). Coba sekali lagi.
      if (err instanceof LlmError && err.kind === 'tool_use_failed' && !retriedMalformed) {
        retriedMalformed = true;
        continue;
      }
      throw err;
    }

    const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (calls.length === 0) {
      const reply = plainText(cleanContent(msg.content));
      if (!reply) throw new LlmError('upstream', 'Penyedia model mengirim jawaban kosong');
      return { reply, toolsUsed: used };
    }

    convo.push({
      role: 'assistant',
      content: cleanContent(msg.content) || null,
      tool_calls: calls.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.function?.name ?? '', arguments: typeof c.function?.arguments === 'string' ? c.function.arguments : '{}' },
      })),
    });

    for (let i = 0; i < calls.length; i += 1) {
      const call = calls[i];
      const name = call.function?.name ?? '';
      let result;
      if (i >= MAX_TOOL_CALLS_PER_STEP || totalCalls >= MAX_TOOL_CALLS_TOTAL) {
        result = { error: 'Terlalu banyak pemanggilan fungsi sekaligus. Jawab dengan data yang sudah ada atau persempit pertanyaan.' };
      } else {
        totalCalls += 1;
        result = await executeTool(name, call.function?.arguments);
        if (!result.error && !used.some((u) => u.name === name)) used.push({ name });
      }
      convo.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
    }
  }

  return {
    reply: 'Pertanyaan ini butuh terlalu banyak langkah. Coba persempit, misalnya satu tanggal, satu bulan, atau satu produk.',
    toolsUsed: used,
  };
}
