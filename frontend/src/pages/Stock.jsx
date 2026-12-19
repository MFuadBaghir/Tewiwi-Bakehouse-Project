import { useState } from 'react';
import { History, Pencil, Plus, PencilLine } from 'lucide-react';
import { get, post, put } from '../api.js';
import { useFetch } from '../hooks.js';
import { Alert, Drawer, EmptyState, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../ui.jsx';
import { MOVEMENT_LABEL, formatDate, num } from '../format.js';

const todayIso = () => new Date().toLocaleDateString('en-CA');

export default function StockPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useFetch(() => get('/api/ingredients'), []);
  const [showInactive, setShowInactive] = useState(false);
  const [movement, setMovement] = useState(null);
  const [history, setHistory] = useState(null);
  const [form, setForm] = useState(null);

  const all = data ?? [];
  const list = all.filter((i) => showInactive || i.is_active);
  const lowCount = all.filter((i) => i.is_active && i.is_low).length;

  return (
    <>
      <PageHeader
        title="Stok bahan"
        subtitle="Stok dihitung dari catatan keluar masuk bahan, bukan diketik langsung. Setiap perubahan tercatat di riwayat."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setForm({ ingredient: null })}>
            <Plus size={18} /> Tambah bahan
          </button>
        }
      />
      {lowCount > 0 && (
        <Alert kind="warn">
          <strong>{lowCount} bahan</strong> sudah di bawah atau sama dengan batas minimum. Segera cek sebelum jadwal produksi berikutnya.
        </Alert>
      )}
      <div className="filters">
        <label className="check">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Tampilkan bahan nonaktif
        </label>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {!data && loading ? (
        <Loading />
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState title="Belum ada bahan" text="Tambahkan bahan baku beserta stok awal dan batas minimumnya." />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table rtable">
            <thead>
              <tr>
                <th>Bahan</th>
                <th className="right">Stok</th>
                <th className="right">Batas minimum</th>
                <th>Kondisi</th>
                <th className="right">Dipakai</th>
                <th className="right">Terbuang</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id} className={i.is_active ? '' : 'is-muted'}>
                  <td data-label="Bahan">
                    <div>
                      <strong>{i.name}</strong>
                      {i.note && <div className="small muted">{i.note}</div>}
                    </div>
                  </td>
                  <td data-label="Stok" className="right num nowrap">
                    <strong style={{ fontSize: 17 }}>{num(i.stock)}</strong> {i.unit}
                  </td>
                  <td data-label="Batas minimum" className="right num nowrap">
                    {num(i.min_stock)} {i.unit}
                  </td>
                  <td data-label="Kondisi">
                    {!i.is_active ? <span className="badge neutral plain">Nonaktif</span> : i.is_low ? <span className="badge low">Hampir habis</span> : <span className="badge good">Aman</span>}
                  </td>
                  <td data-label="Dipakai" className="right num nowrap">
                    {num(i.total_digunakan)} {i.unit}
                  </td>
                  <td data-label="Terbuang" className="right num nowrap">
                    {num(i.total_terbuang)} {i.unit}
                  </td>
                  <td data-label="">
                    <div className="row-actions">
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => setMovement(i)}>
                        <PencilLine size={14} /> Catat
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setHistory(i)} aria-label={`Riwayat ${i.name}`}>
                        <History size={14} />
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setForm({ ingredient: i })} aria-label={`Ubah ${i.name}`}>
                        <Pencil size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {movement && (
        <MovementForm
          ingredient={movement}
          onClose={() => setMovement(null)}
          onSaved={(updated) => {
            toast.success(`Stok ${updated.name} sekarang ${num(updated.stock)} ${updated.unit}`);
            setMovement(null);
            reload();
          }}
        />
      )}
      {history && <HistoryDrawer ingredient={history} onClose={() => setHistory(null)} />}
      {form && (
        <IngredientForm
          ingredient={form.ingredient}
          onClose={() => setForm(null)}
          onSaved={() => {
            toast.success(form.ingredient ? 'Bahan diperbarui' : 'Bahan ditambahkan');
            setForm(null);
            reload();
          }}
        />
      )}
    </>
  );
}

function MovementForm({ ingredient, onClose, onSaved }) {
  const [type, setType] = useState('masuk');
  const [qty, setQty] = useState('');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const q = Number(qty);
    if (!qty || !(q > 0)) return setError({ message: 'Jumlah harus lebih dari 0' });
    setSaving(true);
    try {
      onSaved(await post(`/api/ingredients/${ingredient.id}/movements`, { movement_type: type, quantity: q, occurred_on: date, note: note.trim() || null }));
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Catat stok ${ingredient.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="movement-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan catatan'}
          </button>
        </>
      }
    >
      <form id="movement-form" className="stack" onSubmit={submit} noValidate>
        <p className="muted">
          Stok sekarang: <strong className="num">{num(ingredient.stock)} {ingredient.unit}</strong>
        </p>
        {error && <Alert kind="error">{error.message}</Alert>}
        <div className="form-grid">
          <Field label="Jenis catatan">
            <select className="select" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="masuk">Masuk (belanja atau tambahan)</option>
              <option value="digunakan">Digunakan untuk produksi</option>
              <option value="terbuang">Terbuang atau rusak</option>
              <option value="keluar">Keluar (alasan lain)</option>
            </select>
          </Field>
          <Field label={`Jumlah (${ingredient.unit})`}>
            <input className="input num" type="number" min="0" step="any" inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="Tanggal">
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Catatan (opsional)">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function HistoryDrawer({ ingredient, onClose }) {
  const { data, error, loading } = useFetch(() => get(`/api/ingredients/${ingredient.id}/movements`), [ingredient.id]);
  const plus = new Set(['awal', 'masuk']);
  return (
    <Drawer title={`Riwayat ${ingredient.name}`} onClose={onClose}>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : (data ?? []).length === 0 ? (
        <p className="muted">Belum ada catatan.</p>
      ) : (
        <ul className="lines">
          {data.map((m) => (
            <li key={m.id}>
              <span>
                <strong>{MOVEMENT_LABEL[m.movement_type]}</strong>
                <div className="small muted">
                  {formatDate(m.occurred_on)}
                  {m.note ? `, ${m.note}` : ''}
                  {m.created_by_name ? ` (${m.created_by_name})` : ''}
                </div>
              </span>
              <strong className="num nowrap" style={{ color: plus.has(m.movement_type) ? 'var(--ok)' : 'var(--danger)' }}>
                {plus.has(m.movement_type) ? '+' : '-'}
                {num(m.quantity)} {ingredient.unit}
              </strong>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}

function IngredientForm({ ingredient, onClose, onSaved }) {
  const isEdit = Boolean(ingredient);
  const [name, setName] = useState(ingredient?.name ?? '');
  const [unit, setUnit] = useState(ingredient?.unit ?? 'kg');
  const [min, setMin] = useState(ingredient?.min_stock ?? 0);
  const [initial, setInitial] = useState(0);
  const [note, setNote] = useState(ingredient?.note ?? '');
  const [active, setActive] = useState(ingredient?.is_active ?? true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError({ message: 'Nama bahan wajib diisi' });
    if (!unit.trim()) return setError({ message: 'Satuan wajib diisi' });
    if (Number(min) < 0 || Number(initial) < 0) return setError({ message: 'Angka tidak boleh negatif' });
    setSaving(true);
    try {
      if (isEdit) await put(`/api/ingredients/${ingredient.id}`, { name: name.trim(), unit: unit.trim(), min_stock: Number(min), note: note.trim() || null, is_active: active });
      else await post('/api/ingredients', { name: name.trim(), unit: unit.trim(), min_stock: Number(min), initial_stock: Number(initial), note: note.trim() || null });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isEdit ? `Ubah ${ingredient.name}` : 'Tambah bahan'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="ingredient-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </button>
        </>
      }
    >
      <form id="ingredient-form" className="stack" onSubmit={submit} noValidate>
        {error && <Alert kind="error">{error.message}</Alert>}
        <div className="form-grid">
          <Field label="Nama bahan" className="span-2">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Satuan">
            <input className="input" list="satuan" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={20} />
            <datalist id="satuan">
              {['kg', 'gram', 'liter', 'ml', 'butir', 'pak', 'pcs'].map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label="Batas minimum" hint="Stok pada atau di bawah angka ini ditandai hampir habis.">
            <input className="input num" type="number" min="0" step="any" value={min} onChange={(e) => setMin(e.target.value)} />
          </Field>
          {!isEdit && (
            <Field label="Stok awal" className="span-2" hint="Dicatat sebagai catatan stok awal di riwayat.">
              <input className="input num" type="number" min="0" step="any" value={initial} onChange={(e) => setInitial(e.target.value)} />
            </Field>
          )}
          {isEdit && (
            <Field label="Status" className="span-2">
              <select className="select" value={active ? 'ya' : 'tidak'} onChange={(e) => setActive(e.target.value === 'ya')}>
                <option value="ya">Aktif</option>
                <option value="tidak">Nonaktif</option>
              </select>
            </Field>
          )}
          <Field label="Catatan (opsional)" className="span-2">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
