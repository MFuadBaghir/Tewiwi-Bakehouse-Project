import { Router } from 'express';
import { z } from 'zod';
import { ah, ApiError } from '../lib/errors.js';
import { parse } from '../lib/validate.js';
import { today } from '../lib/clock.js';
import { DEFAULT_LLM_MODEL, LlmError, isConfigured, runToolConversation } from '../lib/llm.js';
import { ASSISTANT_NAME, buildSystemPrompt, buildToolset } from '../lib/chatTools.js';

const MAX_MESSAGES = 12;
const MAX_CONTENT = 2000;

const bodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant'], { errorMap: () => ({ message: 'Peran pesan harus user atau assistant' }) }),
        content: z.string({ required_error: 'Isi pesan wajib diisi', invalid_type_error: 'Isi pesan harus berupa teks' }).trim().min(1, 'Isi pesan wajib diisi').max(MAX_CONTENT, `Pesan terlalu panjang (maksimal ${MAX_CONTENT} karakter)`),
      }),
      { required_error: 'Daftar pesan wajib diisi', invalid_type_error: 'Daftar pesan tidak valid' },
    )
    .min(1, 'Daftar pesan wajib diisi')
    .max(MAX_MESSAGES, `Terlalu banyak pesan (maksimal ${MAX_MESSAGES})`),
});

// Pembatas pemakaian dalam memori: per pengguna per menit, dan total per hari untuk seluruh aplikasi.
// Tujuannya melindungi kuota gratis penyedia model; hitungan kembali nol bila server dimulai ulang.
export function createChatLimiter({ perMinute, perDay, now = () => Date.now(), dayKey = () => today() }) {
  const recent = new Map();
  let day = dayKey();
  let usedToday = 0;
  const resetDayIfNeeded = () => {
    const k = dayKey();
    if (k !== day) {
      day = k;
      usedToday = 0;
    }
  };
  return {
    take(userId) {
      resetDayIfNeeded();
      const t = now();
      const stamps = (recent.get(userId) ?? []).filter((x) => t - x < 60_000);
      if (stamps.length >= perMinute) {
        recent.set(userId, stamps);
        return { ok: false, reason: 'minute', retryAfterSec: Math.max(1, Math.ceil((60_000 - (t - stamps[0])) / 1000)) };
      }
      if (usedToday >= perDay) return { ok: false, reason: 'day', retryAfterSec: undefined };
      stamps.push(t);
      recent.set(userId, stamps);
      usedToday += 1;
      return { ok: true };
    },
    // Dipakai bila permintaan gagal sebelum sampai ke penyedia model (jangan menghabiskan jatah).
    refund(userId) {
      const stamps = recent.get(userId);
      if (stamps?.length) stamps.pop();
      if (usedToday > 0) usedToday -= 1;
    },
    usage() {
      resetDayIfNeeded();
      return { used_today: usedToday, remaining_today: Math.max(0, perDay - usedToday) };
    },
  };
}

const MODEL_GONE = /model/i;
const MODEL_GONE_WORDS = /(does not exist|not found|decommission|deprecat|no access|do not have access)/i;

function toApiError(err) {
  if (!(err instanceof LlmError)) return err;
  switch (err.kind) {
    case 'not_configured':
      return new ApiError(503, 'CHAT_NOT_CONFIGURED', 'Chatbot belum diaktifkan. Isi LLM_API_KEY di file .env backend.');
    case 'auth':
      return new ApiError(502, 'CHAT_PROVIDER_AUTH', 'Kunci API penyedia model ditolak. Periksa LLM_API_KEY di .env backend.');
    case 'rate_limit':
      return new ApiError(429, 'CHAT_PROVIDER_BUSY', 'Batas pemakaian gratis penyedia model sedang tercapai. Tunggu sebentar lalu coba lagi.', { retry_after_sec: err.retryAfterSec ?? 30 });
    case 'timeout':
      return new ApiError(504, 'CHAT_TIMEOUT', 'Penyedia model terlalu lama menjawab. Coba lagi.');
    case 'network':
      return new ApiError(502, 'CHAT_PROVIDER_UNREACHABLE', 'Server tidak bisa menghubungi penyedia model. Periksa koneksi internet server.');
    case 'bad_request': {
      const detail = String(err.message).replace(/[.\s]+$/, '');
      if (MODEL_GONE.test(detail) && MODEL_GONE_WORDS.test(detail)) {
        return new ApiError(
          502,
          'CHAT_PROVIDER_REJECTED',
          `Model AI tidak tersedia untuk kunci ini (${detail}). Groq menghentikan model lama secara berkala, jadi ganti LLM_MODEL di .env backend (contoh: ${DEFAULT_LLM_MODEL}) lalu jalankan ulang backend.`,
        );
      }
      return new ApiError(502, 'CHAT_PROVIDER_REJECTED', `Penyedia model menolak permintaan: ${detail}. Periksa LLM_MODEL di .env backend.`);
    }
    default:
      return new ApiError(502, 'CHAT_PROVIDER_ERROR', 'Penyedia model sedang bermasalah. Coba lagi sebentar lagi.');
  }
}

export default function chatRouter({ db, config }) {
  const r = Router();
  const llm = config.llm;
  const limiter = createChatLimiter({ perMinute: llm?.perMinute ?? 3, perDay: llm?.perDay ?? 40 });
  const includePayroll = Boolean(llm?.includePayroll);

  r.get(
    '/status',
    ah(async (req, res) => {
      const toolset = buildToolset({ db, user: req.user, includePayroll });
      res.json({
        data: {
          enabled: isConfigured(llm),
          assistant: { name: ASSISTANT_NAME },
          model: isConfigured(llm) ? llm.model : null,
          limits: { per_minute: llm?.perMinute ?? 3, per_day: llm?.perDay ?? 40, ...limiter.usage() },
          payroll_enabled: includePayroll && req.user?.role === 'owner',
          tools: toolset.names.map((n) => toolset.meta(n)),
        },
      });
    }),
  );

  r.post(
    '/',
    ah(async (req, res) => {
      const { messages } = parse(bodySchema, req.body);
      if (messages[messages.length - 1].role !== 'user') {
        throw new ApiError(400, 'VALIDATION_ERROR', 'Pesan terakhir harus dari pengguna');
      }
      if (!isConfigured(llm)) throw toApiError(new LlmError('not_configured', ''));

      const slot = limiter.take(req.user.id);
      if (!slot.ok) {
        throw slot.reason === 'minute'
          ? new ApiError(429, 'CHAT_RATE_LIMITED', `Terlalu cepat. Coba lagi dalam ${slot.retryAfterSec} detik.`, { retry_after_sec: slot.retryAfterSec })
          : new ApiError(429, 'CHAT_DAILY_LIMIT', 'Batas pertanyaan hari ini sudah tercapai. Coba lagi besok.');
      }

      const toolset = buildToolset({ db, user: req.user, includePayroll });
      try {
        const { reply, toolsUsed } = await runToolConversation({
          llm,
          system: buildSystemPrompt({ user: req.user, includePayroll, timezone: config.timezone }),
          messages,
          tools: toolset.definitions,
          executeTool: toolset.execute,
        });
        res.json({ data: { reply, tools_used: toolsUsed.map((t) => toolset.meta(t.name)), model: llm.model } });
      } catch (err) {
        if (err instanceof LlmError) {
          // Kunci salah atau model salah bukan salah pengguna; jatah dikembalikan.
          if (err.kind === 'auth' || err.kind === 'bad_request' || err.kind === 'network') limiter.refund(req.user.id);
          console.error(`[chat] penyedia model gagal: ${err.kind}${err.status ? ` (${err.status})` : ''}`);
        }
        throw toApiError(err);
      }
    }),
  );

  return r;
}
