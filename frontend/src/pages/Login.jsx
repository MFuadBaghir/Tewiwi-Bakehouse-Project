import { useState } from 'react';
import { LogIn } from 'lucide-react';
import { useAuth } from '../auth.jsx';
import { Alert, Field } from '../ui.jsx';
import { ShowcaseScene } from '../doodles.jsx';

export default function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <section className="login-art" aria-hidden="false">
        <div>
          <span className="brand-word" style={{ fontFamily: 'var(--display)', fontWeight: 600, fontSize: 44, lineHeight: 1 }}>
            tewiwi
          </span>
          <span className="brand-pill" style={{ marginLeft: 12 }}>
            bakehouse
          </span>
        </div>
        <ShowcaseScene className="scene" />
        <div>
          <h2>Pesanan, produksi, dan omzet dalam satu tempat.</h2>
          <p>Catat pesanan dari Tally atau WhatsApp, atur kapasitas tiap jadwal kirim, dan siapkan produksi H-2 tanpa menghitung manual.</p>
        </div>
      </section>

      <section className="login-form-wrap">
        <div className="login-card">
          <h1>Masuk</h1>
          <p className="muted" style={{ marginBottom: 20 }}>
            Khusus tim Tewiwi Bakehouse.
          </p>
          <form className="stack" onSubmit={submit} noValidate>
            {error && <Alert kind="error">{error}</Alert>}
            <Field label="Nama pengguna">
              <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus required />
            </Field>
            <Field label="Kata sandi">
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            </Field>
            <button className="btn btn-primary" type="submit" disabled={busy || !username || !password}>
              <LogIn size={18} />
              {busy ? 'Memeriksa...' : 'Masuk'}
            </button>
          </form>
          {import.meta.env.DEV && (
            <p className="muted small" style={{ marginTop: 18 }}>
              Akun contoh (hanya tampil saat pengembangan): <strong>owner</strong> atau <strong>admin</strong>, kata sandi <strong>tewiwi-demo</strong>.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
