import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, RotateCcw, SendHorizontal, ShieldCheck, Trash2 } from 'lucide-react';
import { get, post } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useFetch } from '../hooks.js';
import { Alert, ErrorBox, Loading, PageHeader } from '../ui.jsx';

const MAX_LENGTH = 2000;
const HISTORY_LIMIT = 10;

const SUGGESTIONS = [
  'Berapa omzet dan laba kotor bulan ini?',
  'Pesanan apa saja yang masih menunggu konfirmasi?',
  'Apa yang harus diproduksi untuk jadwal kirim terdekat?',
  'Bahan apa yang stoknya menipis?',
  'Produk mana yang marginnya paling tipis?',
  'Bagaimana riwayat harga tepung?',
];

// Percakapan hanya disimpan selama tab terbuka (sessionStorage), supaya tidak hilang saat pindah halaman lewat tautan sumber.
const storageKey = (userId) => `tewiwi.chat.${userId}`;
function loadThread(userId) {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((m) => m && typeof m.content === 'string' && ['user', 'assistant'].includes(m.role)) : [];
  } catch {
    return [];
  }
}
function saveThread(userId, thread) {
  try {
    sessionStorage.setItem(storageKey(userId), JSON.stringify(thread.slice(-60)));
  } catch {
    /* penyimpanan penuh atau diblokir: percakapan tetap jalan, hanya tidak diingat */
  }
}

// Teks biasa dari model: paragraf dan daftar "- ". Sengaja tanpa HTML atau markdown supaya aman.
function MessageText({ text }) {
  const blocks = [];
  let list = null;
  for (const line of text.split('\n')) {
    const item = line.match(/^\s*[-*]\s+(.*)$/);
    if (item) {
      if (!list) {
        list = [];
        blocks.push({ type: 'list', items: list });
      }
      list.push(item[1]);
    } else {
      list = null;
      if (line.trim()) blocks.push({ type: 'p', text: line.trim() });
    }
  }
  return blocks.map((b, i) =>
    b.type === 'list' ? (
      <ul key={i}>
        {b.items.map((it, j) => (
          <li key={j}>{it}</li>
        ))}
      </ul>
    ) : (
      <p key={i}>{b.text}</p>
    ),
  );
}

let nextId = 1;
const newMessage = (fields) => ({ id: `${Date.now()}-${nextId++}`, ...fields });

export default function ChatPage() {
  const { user } = useAuth();
  const status = useFetch(() => get('/api/chat/status'), []);
  const [thread, setThread] = useState(() => loadThread(user?.id));
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const logRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => saveThread(user?.id, thread), [user?.id, thread]);

  useLayoutEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread, sending]);

  // Kotak ketik tumbuh sesuai isi, sampai 5 baris.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  const ask = useCallback(
    async (question, baseThread) => {
      const userMsg = newMessage({ role: 'user', content: question });
      const withQuestion = [...baseThread, userMsg];
      setThread(withQuestion);
      setSending(true);
      try {
        const messages = withQuestion
          .filter((m) => !m.error)
          .slice(-HISTORY_LIMIT)
          .map((m) => ({ role: m.role, content: m.content }));
        // Pesan pertama yang dikirim harus dari pengguna.
        while (messages.length > 1 && messages[0].role !== 'user') messages.shift();
        const res = await post('/api/chat', { messages });
        setThread((t) => [...t, newMessage({ role: 'assistant', content: res.reply, tools: res.tools_used ?? [] })]);
      } catch (err) {
        setThread((t) => [...t, newMessage({ role: 'assistant', error: true, code: err.code, content: err.message })]);
      } finally {
        setSending(false);
        status.reload();
        inputRef.current?.focus();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [status.reload],
  );

  function submit(e) {
    e?.preventDefault();
    const q = text.trim();
    if (!q || sending || !status.data?.enabled) return;
    setText('');
    ask(q, thread);
  }

  function retry() {
    const idx = thread.map((m) => m.role).lastIndexOf('user');
    if (idx < 0 || sending) return;
    ask(thread[idx].content, thread.slice(0, idx));
  }

  function onKeyDown(e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) submit(e);
  }

  const s = status.data;
  const last = thread[thread.length - 1];
  const canRetry = last?.error && !['CHAT_NOT_CONFIGURED', 'CHAT_DAILY_LIMIT'].includes(last.code);

  return (
    <>
      <PageHeader
        title="Tanya Data"
        subtitle="Tanyakan pesanan, omzet, produksi, stok, dan harga bahan dengan bahasa sehari-hari. Asisten hanya membaca data, tidak mengubah apa pun."
        actions={
          thread.length > 0 && (
            <button type="button" className="btn" onClick={() => setThread([])} disabled={sending}>
              <Trash2 size={18} /> Hapus percakapan
            </button>
          )
        }
      />

      {status.loading && !s && <Loading />}
      {status.error && <ErrorBox error={status.error} onRetry={status.reload} />}

      {s && !s.enabled && (
        <Alert kind="warn">
          <strong>Chatbot belum diaktifkan.</strong>
          {user?.role === 'owner' ? (
            <ol className="plain-steps">
              <li>
                Buat kunci API gratis di <strong>console.groq.com/keys</strong> (tanpa kartu kredit).
              </li>
              <li>
                Isi <code>LLM_API_KEY</code> di file <code>backend/.env</code>, lalu jalankan ulang backend.
              </li>
            </ol>
          ) : (
            <p>Minta owner untuk mengisi kunci API di server agar fitur ini bisa dipakai.</p>
          )}
        </Alert>
      )}

      {s?.enabled && (
        <div className="card chat">
          <div className="chat-log" ref={logRef} aria-live="polite" aria-label="Percakapan">
            {thread.length === 0 && (
              <div className="chat-intro">
                <h2>Mau tahu apa hari ini?</h2>
                <p>Pilih contoh pertanyaan, atau ketik sendiri di bawah.</p>
                <div className="suggest">
                  {SUGGESTIONS.map((q) => (
                    <button key={q} type="button" className="chip" disabled={sending} onClick={() => ask(q, thread)}>
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {thread.map((m) => (
              <div key={m.id} className={`msg ${m.role}${m.error ? ' error' : ''}`}>
                <MessageText text={m.content} />
                {m.tools?.length > 0 && (
                  <div className="msg-sources">
                    <span>Sumber data:</span>
                    {m.tools.map((t) =>
                      t.page ? (
                        <Link key={t.name} to={t.page} className="source-chip">
                          {t.label} <ArrowUpRight size={13} />
                        </Link>
                      ) : (
                        <span key={t.name} className="source-chip">
                          {t.label}
                        </span>
                      ),
                    )}
                  </div>
                )}
              </div>
            ))}

            {sending && (
              <div className="msg assistant typing" role="status">
                <span className="dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                Mengambil data...
              </div>
            )}

            {canRetry && !sending && (
              <div className="chat-retry">
                <button type="button" className="btn btn-sm" onClick={retry}>
                  <RotateCcw size={15} /> Coba lagi
                </button>
              </div>
            )}
          </div>

          <form className="chat-compose" onSubmit={submit}>
            <label className="sr-only" htmlFor="chat-input">
              Pertanyaan
            </label>
            <textarea
              id="chat-input"
              ref={inputRef}
              className="textarea"
              rows={1}
              maxLength={MAX_LENGTH}
              placeholder="Tulis pertanyaan, misalnya: berapa omzet minggu ini?"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              disabled={sending}
            />
            <button type="submit" className="btn btn-primary" disabled={sending || !text.trim()}>
              <SendHorizontal size={18} /> Kirim
            </button>
          </form>

          <div className="chat-foot">
            <span>
              <ShieldCheck size={14} /> Pertanyaan dan data yang dibutuhkan dikirim ke penyedia model ({s.model}). Catatan pesanan, kontak, alamat, dan nama karyawan tidak dikirim
              {s.payroll_enabled ? '; total gaji ikut bisa dikirim karena diaktifkan.' : ', begitu juga data gaji.'}
            </span>
            <span>
              Sisa {s.limits.remaining_today} dari {s.limits.per_day} pertanyaan hari ini. Periksa angka penting di halaman terkait.
            </span>
          </div>
        </div>
      )}
    </>
  );
}
