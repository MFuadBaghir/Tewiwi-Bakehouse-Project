import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, RotateCcw, SendHorizontal, ShieldCheck, Trash2, X } from 'lucide-react';
import { get, post } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useFetch } from '../hooks.js';
import { Alert } from '../ui.jsx';
import mascot from '../assets/tewiwi-mascot.png';

const MAX_LENGTH = 2000;
const HISTORY_LIMIT = 10;
const DEFAULT_NAME = 'Kak Wiwi';

// Campuran pertanyaan data toko dan pertanyaan umum, supaya terlihat bahwa keduanya bisa.
const SUGGESTIONS = [
  'Berapa omzet dan laba kotor bulan ini?',
  'Pesanan apa yang menunggu konfirmasi?',
  'Bahan apa yang stoknya menipis?',
  'Apa yang harus diproduksi untuk jadwal terdekat?',
  'Kenapa brownies bisa bantat?',
  'Apa bedanya sourdough dan roti biasa?',
];

// Percakapan hanya disimpan selama tab terbuka (sessionStorage). Jendela chat ada di semua halaman,
// jadi percakapan tetap ada saat pindah halaman, dan juga bertahan saat halaman dimuat ulang.
const storageKey = (userId) => `tewiwi.chat.${userId}`;
const NUDGE_KEY = 'tewiwi.chat.nudged';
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
const isNarrow = () => window.matchMedia?.('(max-width: 640px)').matches;

export default function ChatWidget() {
  const { user } = useAuth();
  const status = useFetch(() => get('/api/chat/status'), []);
  const [open, setOpen] = useState(false);
  const [nudge, setNudge] = useState(false);
  const [thread, setThread] = useState(() => loadThread(user?.id));
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const logRef = useRef(null);
  const inputRef = useRef(null);
  const fabRef = useRef(null);

  const s = status.data;
  const name = s?.assistant?.name ?? DEFAULT_NAME;

  useEffect(() => saveThread(user?.id, thread), [user?.id, thread]);

  // Sapaan kecil sekali per sesi tab, hanya bila chatbot aktif.
  useEffect(() => {
    if (!s?.enabled || open) return undefined;
    let seen = false;
    try {
      seen = sessionStorage.getItem(NUDGE_KEY) === '1';
    } catch {
      seen = true;
    }
    if (seen) return undefined;
    const show = setTimeout(() => {
      setNudge(true);
      try {
        sessionStorage.setItem(NUDGE_KEY, '1');
      } catch {
        /* abaikan */
      }
    }, 1500);
    const hide = setTimeout(() => setNudge(false), 11000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [s?.enabled, open]);

  useLayoutEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread, sending, open]);

  // Kotak ketik tumbuh sesuai isi, sampai sekitar 5 baris.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [text, open]);

  const openPanel = useCallback(() => {
    setNudge(false);
    setOpen(true);
    status.reload();
  }, [status]);

  const closePanel = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) setTimeout(() => fabRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => {
      if (!isNarrow()) inputRef.current?.focus();
    }, 50);
    const onKey = (e) => {
      if (e.key === 'Escape') closePanel();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, closePanel]);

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
        if (!isNarrow()) inputRef.current?.focus();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [status.reload],
  );

  function submit(e) {
    e?.preventDefault();
    const q = text.trim();
    if (!q || sending || !s?.enabled) return;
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

  const last = thread[thread.length - 1];
  const canRetry = last?.error && !['CHAT_NOT_CONFIGURED', 'CHAT_DAILY_LIMIT'].includes(last.code);

  return (
    <div className="no-print">
      {nudge && !open && (
        <div className="cw-nudge" role="status">
          <button type="button" className="link" onClick={openPanel}>
            Halo, Kak! Mau tanya data toko atau tips baking? Aku {name}.
          </button>
          <button type="button" className="icon-btn" aria-label="Tutup sapaan" onClick={() => setNudge(false)}>
            <X size={16} />
          </button>
        </div>
      )}

      {open && (
        <section className="cw-panel" role="dialog" aria-label={`Chat dengan ${name}`}>
          <header className="cw-head">
            <img className="cw-ava" src={mascot} width="44" height="44" alt="" />
            <div className="cw-head-text">
              <strong>{name}</strong>
              <span>Baker Tewiwi, siap bantu baca data toko</span>
            </div>
            {thread.length > 0 && (
              <button type="button" className="icon-btn" onClick={() => setThread([])} disabled={sending} aria-label="Hapus percakapan" title="Hapus percakapan">
                <Trash2 size={19} />
              </button>
            )}
            <button type="button" className="icon-btn" onClick={() => closePanel()} aria-label="Tutup chat" title="Tutup">
              <X size={22} />
            </button>
          </header>

          <div className="cw-log" ref={logRef} aria-live="polite" aria-label="Percakapan">
            <div className="cw-row assistant">
              <img className="cw-ava" src={mascot} width="30" height="30" alt="" />
              <div className="msg assistant">
                <p>
                  Halo, Kak! Aku {name}, baker di Tewiwi Bakehouse. Aku bisa bantu baca data pesanan, omzet, produksi, stok, dan harga bahan, atau ngobrol soal baking. Mau tanya apa hari ini?
                </p>
              </div>
            </div>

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
                  <p>Minta owner untuk mengisi kunci API di server agar {name} bisa dipakai.</p>
                )}
              </Alert>
            )}
            {status.error && !s && <Alert kind="error">Status chat tidak bisa dimuat: {status.error.message}</Alert>}

            {s?.enabled && thread.length === 0 && (
              <div className="cw-suggest">
                {SUGGESTIONS.map((q) => (
                  <button key={q} type="button" className="chip" disabled={sending} onClick={() => ask(q, thread)}>
                    {q}
                  </button>
                ))}
              </div>
            )}

            {thread.map((m) =>
              m.role === 'user' ? (
                <div key={m.id} className="cw-row user">
                  <div className="msg user">
                    <MessageText text={m.content} />
                  </div>
                </div>
              ) : (
                <div key={m.id} className="cw-row assistant">
                  <img className="cw-ava" src={mascot} width="30" height="30" alt="" />
                  <div className={`msg assistant${m.error ? ' error' : ''}`}>
                    <MessageText text={m.content} />
                    {m.tools?.length > 0 && (
                      <div className="msg-sources">
                        <span>Sumber data:</span>
                        {m.tools.map((t) =>
                          t.page ? (
                            <Link key={t.name} to={t.page} className="source-chip" onClick={() => isNarrow() && closePanel(false)}>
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
                </div>
              ),
            )}

            {sending && (
              <div className="cw-row assistant">
                <img className="cw-ava" src={mascot} width="30" height="30" alt="" />
                <div className="msg assistant typing" role="status">
                  <span className="dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                  {name} lagi mengecek...
                </div>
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

          {s?.enabled && (
            <>
              <form className="cw-compose" onSubmit={submit}>
                <label className="sr-only" htmlFor="chat-input">
                  Pertanyaan untuk {name}
                </label>
                <textarea
                  id="chat-input"
                  ref={inputRef}
                  className="textarea"
                  rows={1}
                  maxLength={MAX_LENGTH}
                  placeholder="Tulis pertanyaan di sini..."
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={onKeyDown}
                  disabled={sending}
                />
                <button type="submit" className="btn btn-primary" disabled={sending || !text.trim()} aria-label="Kirim">
                  <SendHorizontal size={18} />
                </button>
              </form>
              <div className="cw-foot">
                <ShieldCheck size={13} /> Pertanyaan dan data yang dibutuhkan dikirim ke penyedia model ({s.model}). Catatan pesanan, kontak, alamat, dan nama karyawan tidak dikirim
                {s.payroll_enabled ? '; total gaji ikut bisa dikirim karena diaktifkan.' : ', begitu juga data gaji.'} Sisa {s.limits.remaining_today} dari {s.limits.per_day} pertanyaan hari ini. Jawaban AI bisa keliru, periksa angka penting di halaman terkait.
              </div>
            </>
          )}
        </section>
      )}

      <button
        type="button"
        ref={fabRef}
        className={`cw-fab${open ? ' open' : ''}`}
        onClick={() => (open ? closePanel(false) : openPanel())}
        aria-label={open ? `Tutup chat dengan ${name}` : `Buka chat dengan ${name}`}
        aria-expanded={open}
      >
        {open ? <X size={30} /> : <img src={mascot} width="66" height="66" alt="" />}
      </button>
    </div>
  );
}
