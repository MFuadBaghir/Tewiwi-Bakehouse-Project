import { useState } from 'react';
import { History, Pencil, Plus, PencilLine, Receipt } from 'lucide-react';
import { get, patch, post, put } from '../api.js';
import { useFetch } from '../hooks.js';
import { Alert, Drawer, EmptyState, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../ui.jsx';
import { MOVEMENT_LABEL, formatDate, formatDay, num, periodLabel, rupiah, unitPrice } from '../format.js';

const todayIso = () => new Date().toLocaleDateString('en-CA');

function usageLine(i) {
  const parts = [];
  if (i.recipe_count > 0) parts.push(`Dipakai di ${i.recipe_count} resep`);
  if (i.total_digunakan > 0) parts.push(`terpakai ${num(i.total_digunakan)} ${i.unit}`);
  if (i.total_terbuang > 0) parts.push(`terbuang ${num(i.total_terbuang)} ${i.unit}`);
  return parts.length ? parts.join(', ') : 'Belum dipakai di resep';
}

export default function StockPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useFetch(() => get('/api/ingredients'), []);
  const purchases = useFetch(() => get('/api/ingredients/purchases'), []);
  const [showInactive, setShowInactive] = useState(false);
  const [movement, setMovement] = useState(null);
  const [history, setHistory] = useState(null);
  const [form, setForm] = useState(null);
  const [showPurchases, setShowPurchases] = useState(false);

  const all = data ?? [];
  const list = all.filter((i) => showInactive || i.is_active);
  const active = all.filter((i) => i.is_active);
  const lowCount = active.filter((i) => i.is_low).length;
  const unpriced = active.filter((i) => i.unit_cost == null);
  const stockValue = active.reduce((s, i) => s + (i.stock_value ?? 0), 0);
  const p = purchases.data;

  function refresh() {
    reload();
    purchases.reload();
  }

  return (
    <>
      <PageHeader
        title="Stok bahan"
        subtitle="Stok dihitung dari catatan keluar masuk bahan, bukan diketik langsung. Harga bahan dipakai untuk menghitung biaya produk dan laba."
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
      {unpriced.length > 0 && (
        <Alert kind="warn">
          <strong>{unpriced.length} bahan belum punya harga:</strong> {unpriced.map((i) => i.name).join(', ')}. Tanpa harga, biaya bahan produk yang memakainya tidak lengkap dan laba terlihat lebih tinggi dari sebenarnya.
        </Alert>
      )}

      <div className="grid grid-stats">
        <div className="card stat tint-sky">
          <div className="label">Nilai stok sekarang</div>
          <div className="value num">{rupiah(stockValue)}</div>
          <div className="hint">Stok x harga per satuan{unpriced.length ? `. ${unpriced.length} bahan tanpa harga belum dihitung.` : '.'}</div>
        </div>
        <button type="button" className="card stat stat-button" onClick={() => setShowPurchases(true)} disabled={!p}>
          <div className="label">
            <Receipt size={16} /> Belanja bahan {p ? periodLabel(p.period.from.slice(0, 7)) : 'bulan ini'}
          </div>
          <div className="value num">{rupiah(p?.total ?? 0)}</div>
          <div className="hint">
            {p ? `${p.count} pembelian${p.without_price_count ? `, ${p.without_price_count} belum ada harga` : ''}. Klik untuk melihat daftar.` : 'Memuat...'}
          </div>
        </button>
        <div className="card stat">
          <div className="label">Bahan aktif</div>
          <div className="value num">{active.length}</div>
          <div className="hint">{active.length - unpriced.length} sudah berharga</div>
        </div>
      </div>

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
          <EmptyState title="Belum ada bahan" text="Tambahkan bahan baku beserta stok awal, harga, dan batas minimumnya." />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table rtable">
            <thead>
              <tr>
                <th>Bahan</th>
                <th className="right">Stok</th>
                <th>Kondisi</th>
                <th className="right">Harga per satuan</th>
                <th className="right">Nilai stok</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((i) => (
                <tr key={i.id} className={i.is_active ? '' : 'is-muted'}>
                  <td data-label="Bahan">
                    <div>
                      <strong>{i.name}</strong>
                      <div className="small muted">
                        {usageLine(i)}
                      </div>
                      {i.note && <div className="small muted">{i.note}</div>}
                    </div>
                  </td>
                  <td data-label="Stok" className="right num nowrap">
                    <div>
                      <strong style={{ fontSize: 17 }}>{num(i.stock)}</strong> {i.unit}
                    </div>
                    <div className="small muted">min {num(i.min_stock)} {i.unit}</div>
                  </td>
                  <td data-label="Kondisi">
                    {!i.is_active ? <span className="badge neutral plain">Nonaktif</span> : i.is_low ? <span className="badge low">Hampir habis</span> : <span className="badge good">Aman</span>}
                  </td>
                  <td data-label="Harga per satuan" className="right num nowrap">
                    {i.unit_cost == null ? (
                      <button type="button" className="badge low" style={{ border: 0, cursor: 'pointer' }} onClick={() => setForm({ ingredient: i })}>
                        Belum ada harga
                      </button>
                    ) : (
                      <div>
                        <strong>{unitPrice(i.unit_cost)}</strong>
                        <div className="small muted">per {i.unit}</div>
                      </div>
                    )}
                  </td>
                  <td data-label="Nilai stok" className="right num nowrap">
                    {i.stock_value == null ? '-' : rupiah(i.stock_value)}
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
            refresh();
          }}
        />
      )}
      {history && <HistoryDrawer ingredient={history} onChanged={refresh} onClose={() => setHistory(null)} />}
      {showPurchases && p && <PurchasesDrawer data={p} onClose={() => setShowPurchases(false)} />}
      {form && (
        <IngredientForm
          ingredient={form.ingredient}
          onClose={() => setForm(null)}
          onSaved={() => {
            toast.success(form.ingredient ? 'Bahan diperbarui' : 'Bahan ditambahkan');
            setForm(null);
            refresh();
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
  const [total, setTotal] = useState('');
  const [updatePrice, setUpdatePrice] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const q = Number(qty);
  const t = Number(total);
  const perUnit = type === 'masuk' && q > 0 && t > 0 ? t / q : null;

  async function submit(e) {
    e.preventDefault();
    setError(null);
    if (!qty || !(q > 0)) return setError({ message: 'Jumlah harus lebih dari 0' });
    const body = { movement_type: type, quantity: q, occurred_on: date, note: note.trim() || null };
    if (type === 'masuk' && total !== '') {
      if (!Number.isInteger(t) || t <= 0) return setError({ message: 'Total harga belanja harus bilangan bulat rupiah lebih dari 0' });
      body.total_cost = t;
      body.update_price = updatePrice;
    }
    setSaving(true);
    try {
      onSaved(await post(`/api/ingredients/${ingredient.id}/movements`, body));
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
          {ingredient.unit_cost != null && <>, harga acuan <strong className="num">{unitPrice(ingredient.unit_cost)}</strong> per {ingredient.unit}</>}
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
          {type === 'masuk' && (
            <>
              <Field
                label="Total harga belanja (Rp)"
                className="span-2"
                hint={perUnit != null ? `Harga per ${ingredient.unit}: ${unitPrice(Math.round(perUnit * 100) / 100)}` : 'Total uang yang dibayar untuk jumlah di atas. Isi agar belanja tercatat di laba dan harga bahan ikut diperbarui.'}
              >
                <input className="input num" type="number" min="0" step="500" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} />
              </Field>
              {total !== '' && (
                <label className="check span-2">
                  <input type="checkbox" checked={updatePrice} onChange={(e) => setUpdatePrice(e.target.checked)} />
                  Perbarui harga bahan dengan harga belanja ini
                </label>
              )}
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}

function HistoryDrawer({ ingredient, onChanged, onClose }) {
  const toast = useToast();
  const { data, error, loading, reload } = useFetch(() => get(`/api/ingredients/${ingredient.id}/movements`), [ingredient.id]);
  const [editing, setEditing] = useState(null);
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
                {m.schedule_date && <div className="small muted">Dari rekap produksi {formatDay(m.schedule_date)}</div>}
                {m.movement_type === 'masuk' && (
                  <div className="small">
                    {m.total_cost != null ? (
                      <>
                        {rupiah(m.total_cost)} ({unitPrice(m.unit_cost)} per {ingredient.unit}){' '}
                      </>
                    ) : (
                      <span className="muted">Harga belum dicatat </span>
                    )}
                    <button type="button" className="link-button" onClick={() => setEditing(m)}>
                      {m.total_cost != null ? 'Ubah harga' : 'Isi harga'}
                    </button>
                  </div>
                )}
              </span>
              <strong className="num nowrap" style={{ color: plus.has(m.movement_type) ? 'var(--ok)' : 'var(--danger)' }}>
                {plus.has(m.movement_type) ? '+' : '-'}
                {num(m.quantity)} {ingredient.unit}
              </strong>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <PriceEditForm
          ingredient={ingredient}
          movement={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            toast.success('Harga pembelian diperbarui');
            setEditing(null);
            reload();
            onChanged();
          }}
        />
      )}
    </Drawer>
  );
}

function PriceEditForm({ ingredient, movement, onClose, onSaved }) {
  const [total, setTotal] = useState(movement.total_cost ?? '');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const t = Number(total);
    if (total !== '' && (!Number.isInteger(t) || t <= 0)) return setError({ message: 'Total harga harus bilangan bulat rupiah lebih dari 0' });
    setSaving(true);
    try {
      await patch(`/api/ingredients/${ingredient.id}/movements/${movement.id}`, { total_cost: total === '' ? null : t });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  const perUnit = Number(total) > 0 ? Number(total) / movement.quantity : null;
  return (
    <Modal
      title={`Harga belanja ${ingredient.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="price-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan harga'}
          </button>
        </>
      }
    >
      <form id="price-form" className="stack" onSubmit={submit} noValidate>
        <p className="muted">
          Pembelian {formatDate(movement.occurred_on)}: {num(movement.quantity)} {ingredient.unit}. Jumlahnya tidak bisa diubah, hanya harganya.
        </p>
        {error && <Alert kind="error">{error.message}</Alert>}
        <Field label="Total harga belanja (Rp)" hint={perUnit != null ? `Harga per ${ingredient.unit}: ${unitPrice(Math.round(perUnit * 100) / 100)}. Kosongkan untuk menghapus harga.` : 'Kosongkan untuk menghapus harga.'}>
          <input className="input num" type="number" min="0" step="500" inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value)} />
        </Field>
        <Alert kind="info">Bila ini pembelian berharga yang paling baru, harga acuan bahan ikut menyesuaikan.</Alert>
      </form>
    </Modal>
  );
}

function PurchasesDrawer({ data, onClose }) {
  return (
    <Drawer title={`Belanja bahan ${periodLabel(data.period.from.slice(0, 7))}`} onClose={onClose}>
      <p className="muted">
        Total <strong className="num">{rupiah(data.total)}</strong> dari {data.count} pembelian. Angka yang sama dipakai di halaman Omzet.
      </p>
      {data.without_price_count > 0 && <Alert kind="warn">{data.without_price_count} pembelian belum ada harganya, jadi belum masuk total. Buka riwayat bahan untuk mengisinya.</Alert>}
      {data.items.length === 0 ? (
        <p className="muted">Belum ada pembelian pada periode ini.</p>
      ) : (
        <ul className="lines">
          {data.items.map((m) => (
            <li key={m.id}>
              <span>
                <strong>{m.ingredient_name}</strong>
                <div className="small muted">
                  {formatDate(m.occurred_on)}, {num(m.quantity)} {m.unit}
                  {m.unit_cost != null ? ` (${unitPrice(m.unit_cost)} per ${m.unit})` : ''}
                </div>
              </span>
              <strong className="num nowrap">{m.total_cost != null ? rupiah(m.total_cost) : 'Belum ada harga'}</strong>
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
  const [cost, setCost] = useState(ingredient?.unit_cost ?? '');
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
    if (cost !== '' && !(Number(cost) >= 0)) return setError({ message: 'Harga per satuan tidak boleh negatif' });
    const unitCost = cost === '' ? null : Number(cost);
    setSaving(true);
    try {
      if (isEdit) await put(`/api/ingredients/${ingredient.id}`, { name: name.trim(), unit: unit.trim(), min_stock: Number(min), unit_cost: unitCost, note: note.trim() || null, is_active: active });
      else await post('/api/ingredients', { name: name.trim(), unit: unit.trim(), min_stock: Number(min), initial_stock: Number(initial), unit_cost: unitCost, note: note.trim() || null });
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
        {isEdit && ingredient.unit_cost != null && cost !== '' && Number(cost) !== ingredient.unit_cost && (
          <Alert kind="info">Harga baru langsung mengubah biaya bahan semua produk yang memakai bahan ini, termasuk di halaman Omzet.</Alert>
        )}
        <div className="form-grid">
          <Field label="Nama bahan" className="span-2">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Satuan" hint={isEdit ? 'Tidak bisa diganti bila bahan sudah punya stok, harga, atau resep.' : undefined}>
            <input className="input" list="satuan" value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={20} />
            <datalist id="satuan">
              {['kg', 'gram', 'liter', 'ml', 'butir', 'pak', 'pcs'].map((u) => (
                <option key={u} value={u} />
              ))}
            </datalist>
          </Field>
          <Field label={`Harga per ${unit || 'satuan'} (Rp)`} hint="Boleh dikosongkan dulu. Terisi otomatis saat mencatat belanja dengan total harga.">
            <input className="input num" type="number" min="0" step="any" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
          </Field>
          <Field label="Batas minimum" hint="Stok pada atau di bawah angka ini ditandai hampir habis.">
            <input className="input num" type="number" min="0" step="any" value={min} onChange={(e) => setMin(e.target.value)} />
          </Field>
          {!isEdit && (
            <Field label="Stok awal" hint="Dicatat sebagai catatan stok awal di riwayat.">
              <input className="input num" type="number" min="0" step="any" value={initial} onChange={(e) => setInitial(e.target.value)} />
            </Field>
          )}
          {isEdit && (
            <Field label="Status">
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
