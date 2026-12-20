import { useEffect, useState } from 'react';
import { ListChecks, Package, Pencil, Plus, Trash2, X } from 'lucide-react';
import { del, get, post, put } from '../api.js';
import { useFetch } from '../hooks.js';
import { Alert, ConfirmDialog, EmptyState, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../ui.jsx';
import { COST_REASON_LABEL, lineCost, num, pct, rupiah, smallUnitHint, unitPrice } from '../format.js';

const CATEGORIES = ['Soft sourdough', 'Salt bread', 'Loaf', 'Brownies', 'Paket', 'Lainnya'];

export default function ProductsPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useFetch(() => get('/api/products'), []);
  const [form, setForm] = useState(null);
  const [recipe, setRecipe] = useState(null);
  const [pack, setPack] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  async function toggleActive(p) {
    try {
      await put(`/api/products/${p.id}`, { is_active: !p.is_active });
      toast.success(`${p.name} ${p.is_active ? 'dinonaktifkan' : 'diaktifkan'}`);
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function remove(p) {
    try {
      await del(`/api/products/${p.id}`);
      toast.success(`${p.name} dihapus`);
      setConfirmDelete(null);
      reload();
    } catch (err) {
      setConfirmDelete(null);
      toast.error(err.message);
    }
  }

  const list = data ?? [];
  const incomplete = list.filter((p) => p.is_active && !p.cost_complete);
  return (
    <>
      <PageHeader
        title="Produk"
        subtitle="Harga jual dipakai untuk pesanan baru; pesanan lama tetap memakai harga saat dicatat. Biaya bahan di tabel memakai harga bahan terkini; laporan omzet memakai harga pada tanggal kirim pesanan."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setForm({ product: null })}>
            <Plus size={18} /> Tambah produk
          </button>
        }
      />
      {incomplete.length > 0 && (
        <Alert kind="warn">
          <strong>{incomplete.length} produk dijual belum punya biaya bahan yang lengkap:</strong> {incomplete.map((p) => p.name).join(', ')}. Isi resep (untuk produk paket: isi paketnya) dan harga bahannya agar laba di halaman Omzet akurat.
        </Alert>
      )}
      <ErrorBox error={error} onRetry={reload} />
      {!data && loading ? (
        <Loading />
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState title="Belum ada produk" text="Tambahkan produk beserta harganya." />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table rtable">
            <thead>
              <tr>
                <th>Produk</th>
                <th className="right">Harga jual</th>
                <th className="right" title="Dengan harga bahan terkini">Biaya bahan</th>
                <th className="right">Margin</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((p) => {
                // Produk paket tidak punya resep sendiri: resepnya disusun dari isi paket.
                const packageLike = p.is_package || p.category.trim().toLowerCase() === 'paket';
                return (
                <tr key={p.id} className={p.is_active ? '' : 'is-muted'}>
                  <td data-label="Produk">
                    <div>
                      <strong>{p.name}</strong>
                      <div className="small muted">
                        {p.category}, {p.capacity_units} unit kapasitas{p.is_package ? `, isi ${p.component_count} produk` : ''}
                      </div>
                      {p.shelf_life_note && (
                        <div className="small muted clip" title={p.shelf_life_note}>
                          {p.shelf_life_note}
                        </div>
                      )}
                    </div>
                  </td>
                  <td data-label="Harga jual" className="right num nowrap">
                    {rupiah(p.price)}
                  </td>
                  <td data-label="Biaya bahan" className="right num nowrap">
                    {p.recipe_count === 0 ? (
                      <button type="button" className="badge low" style={{ border: 0, cursor: 'pointer' }} onClick={() => (packageLike ? setPack(p) : setRecipe(p))}>
                        {packageLike ? 'Isi paket belum diisi' : COST_REASON_LABEL.tanpa_resep}
                      </button>
                    ) : (
                      <div>
                        <strong>{rupiah(p.material_cost)}</strong>
                        {p.cost_reason === 'bahan_tanpa_harga' ? (
                          <div className="small" style={{ color: 'var(--danger)' }}>
                            belum lengkap, {p.unpriced_count} bahan tanpa harga
                          </div>
                        ) : (
                          <div className="small muted">{p.is_package ? `dari isi paket (${p.recipe_count} bahan)` : `${p.recipe_count} bahan`}</div>
                        )}
                      </div>
                    )}
                  </td>
                  <td data-label="Margin" className="right num nowrap">
                    {p.margin == null ? (
                      '-'
                    ) : (
                      <div>
                        <strong className={p.margin < 0 ? 'neg' : ''}>{rupiah(p.margin)}</strong>
                        <div className="small muted">{pct(p.margin_pct)} dari harga</div>
                      </div>
                    )}
                  </td>
                  <td data-label="Status">
                    <button type="button" className={`badge ${p.is_active ? 'good' : 'neutral'}`} style={{ border: 0, cursor: 'pointer' }} onClick={() => toggleActive(p)} title="Klik untuk mengubah status">
                      {p.is_active ? 'Dijual' : 'Tidak dijual'}
                    </button>
                  </td>
                  <td data-label="">
                    <div className="row-actions">
                      {!p.is_package && (
                        <button type="button" className="btn btn-sm" onClick={() => setRecipe(p)} aria-label={`Resep ${p.name}`} title="Resep dan biaya bahan">
                          <ListChecks size={14} /> Resep
                        </button>
                      )}
                      {packageLike ? (
                        <button type="button" className="btn btn-sm" onClick={() => setPack(p)} aria-label={`Isi paket ${p.name}`} title="Produk apa saja di dalam paket ini">
                          <Package size={14} /> Isi paket
                        </button>
                      ) : (
                        <button type="button" className="btn btn-sm" onClick={() => setPack(p)} aria-label={`Jadikan ${p.name} sebagai paket`} title="Jadikan paket (biaya dihitung dari produk isinya)">
                          <Package size={14} />
                        </button>
                      )}
                      <button type="button" className="btn btn-sm" onClick={() => setForm({ product: p })} aria-label={`Ubah ${p.name}`}>
                        <Pencil size={14} />
                      </button>
                      <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(p)} aria-label={`Hapus ${p.name}`}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <ProductForm
          product={form.product}
          onClose={() => setForm(null)}
          onSaved={() => {
            toast.success(form.product ? 'Produk diperbarui' : 'Produk ditambahkan');
            setForm(null);
            reload();
          }}
        />
      )}
      {recipe && (
        <RecipeForm
          product={recipe}
          onClose={() => setRecipe(null)}
          onSaved={() => {
            toast.success(`Resep ${recipe.name} disimpan`);
            setRecipe(null);
            reload();
          }}
        />
      )}
      {pack && (
        <PackageForm
          product={pack}
          products={list}
          onClose={() => setPack(null)}
          onSaved={() => {
            toast.success(`Isi paket ${pack.name} disimpan`);
            setPack(null);
            reload();
          }}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          danger
          title={`Hapus ${confirmDelete.name}?`}
          message="Produk yang sudah dipakai pada pesanan tidak bisa dihapus. Nonaktifkan saja agar tidak muncul saat mencatat pesanan. Resep dan isi paketnya ikut terhapus bila produk dihapus. Produk yang masih jadi isi paket lain tidak bisa dihapus."
          confirmLabel="Hapus produk"
          onConfirm={() => remove(confirmDelete)}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </>
  );
}

function RecipeForm({ product, onClose, onSaved }) {
  const recipe = useFetch(() => get(`/api/products/${product.id}/recipe`), [product.id]);
  const ingredients = useFetch(() => get('/api/ingredients'), []);
  const [lines, setLines] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (recipe.data && lines === null) {
      setLines(recipe.data.lines.map((l) => ({ ingredient_id: String(l.ingredient_id), quantity: String(l.quantity) })));
    }
  }, [recipe.data, lines]);

  const all = ingredients.data ?? [];
  const byId = new Map(all.map((i) => [String(i.id), i]));
  const usedIds = new Set((lines ?? []).map((l) => l.ingredient_id));
  const update = (index, patch) => setLines(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  // Pratinjau memakai pembulatan yang sama dengan server (per baris, ke rupiah utuh).
  const costs = (lines ?? []).map((l) => {
    const ing = byId.get(l.ingredient_id);
    return ing && Number(l.quantity) > 0 ? lineCost(l.quantity, ing.unit_cost) : null;
  });
  const missingPrice = (lines ?? []).some((l) => l.ingredient_id && byId.get(l.ingredient_id)?.unit_cost == null);
  const total = costs.reduce((s, c) => s + (c ?? 0), 0);
  const margin = product.price - total;

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const items = [];
    for (const l of lines) {
      if (!l.ingredient_id && !l.quantity) continue;
      const q = Number(l.quantity);
      if (!l.ingredient_id) return setError({ message: 'Pilih bahan untuk setiap baris, atau hapus baris yang kosong' });
      if (!(q > 0)) return setError({ message: `Jumlah ${byId.get(l.ingredient_id)?.name ?? 'bahan'} harus lebih dari 0` });
      items.push({ ingredient_id: Number(l.ingredient_id), quantity: q });
    }
    setSaving(true);
    try {
      await put(`/api/products/${product.id}/recipe`, { items });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  const ready = lines !== null && ingredients.data;
  return (
    <Modal
      wide
      title={`Resep ${product.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="recipe-form" className="btn btn-primary" disabled={saving || !ready}>
            {saving ? 'Menyimpan...' : 'Simpan resep'}
          </button>
        </>
      }
    >
      <ErrorBox error={recipe.error ?? ingredients.error} />
      {!ready ? (
        <Loading />
      ) : (
        <form id="recipe-form" className="stack" onSubmit={submit} noValidate>
          <p className="muted">
            Isi jumlah bahan untuk <strong>satu</strong> {product.name}, dalam satuan bahan (misalnya 0,09 kg untuk 90 gram). Resep ini dipakai untuk biaya bahan, kebutuhan bahan di rekap produksi, dan laba.
          </p>
          {error && <Alert kind="error">{error.message}</Alert>}
          {lines.length === 0 && <p className="muted">Belum ada bahan. Tambahkan bahan pertama di bawah.</p>}
          <div>
            {lines.map((l, index) => {
              const ing = byId.get(l.ingredient_id);
              return (
                <div className="recipe-line" key={index}>
                  <select className="select" value={l.ingredient_id} onChange={(e) => update(index, { ingredient_id: e.target.value })} aria-label="Bahan">
                    <option value="">Pilih bahan...</option>
                    {all
                      .filter((i) => i.is_active || String(i.id) === l.ingredient_id)
                      .map((i) => (
                        <option key={i.id} value={i.id} disabled={usedIds.has(String(i.id)) && String(i.id) !== l.ingredient_id}>
                          {i.name} ({i.unit})
                        </option>
                      ))}
                  </select>
                  <input
                    className="input num"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={l.quantity}
                    onChange={(e) => update(index, { quantity: e.target.value })}
                    placeholder={ing ? `Jumlah (${ing.unit})` : 'Jumlah'}
                    aria-label="Jumlah"
                  />
                  <button type="button" className="btn btn-sm" onClick={() => setLines(lines.filter((_, i) => i !== index))} aria-label="Hapus baris">
                    <X size={14} />
                  </button>
                  {ing && (
                    <div className="meta">
                      {Number(l.quantity) > 0 && smallUnitHint(l.quantity, ing.unit) ? `${smallUnitHint(l.quantity, ing.unit)}. ` : ''}
                      {ing.unit_cost == null ? (
                        <span style={{ color: 'var(--danger)' }}>Bahan ini belum punya harga, isi di halaman Stok bahan.</span>
                      ) : (
                        <>
                          Harga {unitPrice(ing.unit_cost)} per {ing.unit}
                          {costs[index] != null ? `, biaya ${rupiah(costs[index])}` : ''}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div>
            <button type="button" className="btn btn-sm" onClick={() => setLines([...lines, { ingredient_id: '', quantity: '' }])}>
              <Plus size={14} /> Tambah bahan
            </button>
          </div>
          <p className="small muted">Dihitung dengan harga bahan terkini. Di halaman Omzet, biaya tiap pesanan memakai harga bahan pada tanggal kirimnya.</p>
          <div className="recipe-total">
            <div className="spread">
              <span>Biaya bahan per unit</span>
              <strong className="num">{rupiah(total)}</strong>
            </div>
            <div className="spread">
              <span>Harga jual</span>
              <span className="num">{rupiah(product.price)}</span>
            </div>
            <div className="spread">
              <span>Margin</span>
              <strong className={`num ${margin < 0 ? 'neg' : ''}`}>
                {missingPrice || lines.length === 0 ? 'Belum lengkap' : `${rupiah(margin)} (${pct(product.price > 0 ? Math.round((margin / product.price) * 1000) / 10 : null)})`}
              </strong>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

function PackageForm({ product, products, onClose, onSaved }) {
  const current = useFetch(() => get(`/api/products/${product.id}/components`), [product.id]);
  const [lines, setLines] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (current.data && lines === null) {
      setLines(current.data.lines.map((l) => ({ component_id: String(l.component_id), quantity: String(l.quantity) })));
    }
  }, [current.data, lines]);

  // Produk isi: bukan paket itu sendiri dan bukan paket lain (paket di dalam paket belum didukung).
  const choices = products.filter((p) => p.id !== product.id && !p.is_package);
  const byId = new Map(choices.map((p) => [String(p.id), p]));
  const usedIds = new Set((lines ?? []).map((l) => l.component_id));
  const update = (index, patch) => setLines(lines.map((l, i) => (i === index ? { ...l, ...patch } : l)));

  // Pratinjau perkiraan: jumlah x biaya bahan produk isi. Angka resmi muncul di tabel Produk setelah disimpan.
  const costs = (lines ?? []).map((l) => {
    const p = byId.get(l.component_id);
    return p && p.recipe_count > 0 && Number(l.quantity) > 0 ? Math.round(Number(l.quantity) * p.material_cost) : null;
  });
  const incompleteCost = (lines ?? []).some((l) => {
    const p = byId.get(l.component_id);
    return p && (p.recipe_count === 0 || !p.cost_complete);
  });
  const total = costs.reduce((s, c) => s + (c ?? 0), 0);
  const margin = product.price - total;
  const replacesRecipe = !product.is_package && product.recipe_count > 0 && (lines ?? []).length > 0;

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const items = [];
    for (const l of lines) {
      if (!l.component_id && !l.quantity) continue;
      const q = Number(l.quantity);
      if (!l.component_id) return setError({ message: 'Pilih produk untuk setiap baris, atau hapus baris yang kosong' });
      if (!(q > 0)) return setError({ message: `Jumlah ${byId.get(l.component_id)?.name ?? 'produk'} harus lebih dari 0` });
      items.push({ component_id: Number(l.component_id), quantity: q });
    }
    setSaving(true);
    try {
      await put(`/api/products/${product.id}/components`, { items });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  const ready = lines !== null;
  return (
    <Modal
      wide
      title={`Isi paket ${product.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="package-form" className="btn btn-primary" disabled={saving || !ready}>
            {saving ? 'Menyimpan...' : 'Simpan isi paket'}
          </button>
        </>
      }
    >
      <ErrorBox error={current.error} />
      {!ready ? (
        <Loading />
      ) : (
        <form id="package-form" className="stack" onSubmit={submit} noValidate>
          <p className="muted">
            Pilih produk yang ada di dalam <strong>satu</strong> {product.name} dan jumlahnya. Boleh pecahan: misalnya 0,4 berarti dua per lima dari produk ukuran biasa, cocok untuk isi versi mini. Resep paket disusun otomatis dari resep produk isinya, jadi biaya bahan, kebutuhan bahan di rekap produksi, dan stok ikut terhitung tanpa mengisi resep paket secara terpisah.
          </p>
          {replacesRecipe && <Alert kind="info">Produk ini punya resep bahan sendiri. Setelah isi paket disimpan, resep itu diganti dengan resep hasil gabungan isi paket.</Alert>}
          {product.is_package && lines.length === 0 && <Alert kind="warn">Bila isi paket dikosongkan, produk ini bukan paket lagi dan resepnya menjadi kosong.</Alert>}
          {error && <Alert kind="error">{error.message}</Alert>}
          {lines.length === 0 && <p className="muted">Belum ada isi. Tambahkan produk pertama di bawah.</p>}
          <div>
            {lines.map((l, index) => {
              const p = byId.get(l.component_id);
              return (
                <div className="recipe-line" key={index}>
                  <select className="select" value={l.component_id} onChange={(e) => update(index, { component_id: e.target.value })} aria-label="Produk isi">
                    <option value="">Pilih produk...</option>
                    {choices.map((c) => (
                      <option key={c.id} value={c.id} disabled={(usedIds.has(String(c.id)) && String(c.id) !== l.component_id) || c.recipe_count === 0}>
                        {c.name}
                        {c.recipe_count === 0 ? ' (resep belum diisi)' : ''}
                      </option>
                    ))}
                  </select>
                  <input
                    className="input num"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={l.quantity}
                    onChange={(e) => update(index, { quantity: e.target.value })}
                    placeholder="Jumlah per paket"
                    aria-label="Jumlah per paket"
                  />
                  <button type="button" className="btn btn-sm" onClick={() => setLines(lines.filter((_, i) => i !== index))} aria-label="Hapus baris">
                    <X size={14} />
                  </button>
                  {p && (
                    <div className="meta">
                      {p.cost_complete ? (
                        <>
                          Biaya bahan {rupiah(p.material_cost)} per unit
                          {costs[index] != null ? `, kontribusi sekitar ${rupiah(costs[index])}` : ''}
                        </>
                      ) : (
                        <span style={{ color: 'var(--danger)' }}>Biaya bahan produk ini belum lengkap, lengkapi resep dan harga bahannya.</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div>
            <button type="button" className="btn btn-sm" onClick={() => setLines([...lines, { component_id: '', quantity: '' }])}>
              <Plus size={14} /> Tambah produk isi
            </button>
          </div>
          <div className="recipe-total">
            <div className="spread">
              <span>Perkiraan biaya bahan per paket</span>
              <strong className="num">{rupiah(total)}</strong>
            </div>
            <div className="spread">
              <span>Harga jual</span>
              <span className="num">{rupiah(product.price)}</span>
            </div>
            <div className="spread">
              <span>Perkiraan margin</span>
              <strong className={`num ${margin < 0 ? 'neg' : ''}`}>
                {incompleteCost || lines.length === 0 ? 'Belum lengkap' : `${rupiah(margin)} (${pct(product.price > 0 ? Math.round((margin / product.price) * 1000) / 10 : null)})`}
              </strong>
            </div>
          </div>
        </form>
      )}
    </Modal>
  );
}

function ProductForm({ product, onClose, onSaved }) {
  const isEdit = Boolean(product);
  const [name, setName] = useState(product?.name ?? '');
  const [category, setCategory] = useState(product?.category ?? CATEGORIES[0]);
  const [price, setPrice] = useState(product?.price ?? '');
  const [units, setUnits] = useState(product?.capacity_units ?? 1);
  const [shelf, setShelf] = useState(product?.shelf_life_note ?? '');
  const [active, setActive] = useState(product?.is_active ?? true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const p = Number(price);
    const u = Number(units);
    if (!name.trim()) return setError({ message: 'Nama produk wajib diisi' });
    if (price === '' || !Number.isInteger(p) || p < 0) return setError({ message: 'Harga harus bilangan bulat dalam rupiah' });
    if (!Number.isInteger(u) || u < 1) return setError({ message: 'Unit kapasitas harus bilangan bulat minimal 1' });
    const body = { name: name.trim(), category: category.trim() || 'Lainnya', price: p, capacity_units: u, shelf_life_note: shelf.trim() || null, is_active: active };
    setSaving(true);
    try {
      if (isEdit) await put(`/api/products/${product.id}`, body);
      else await post('/api/products', body);
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isEdit ? `Ubah ${product.name}` : 'Tambah produk'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="product-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </button>
        </>
      }
    >
      <form id="product-form" className="stack" onSubmit={submit} noValidate>
        {error && <Alert kind="error">{error.message}</Alert>}
        {isEdit && product.price !== Number(price) && price !== '' && (
          <Alert kind="info">Harga baru hanya berlaku untuk pesanan yang dicatat setelah ini. Pesanan lama tidak berubah.</Alert>
        )}
        {!isEdit && <Alert kind="info">Setelah produk disimpan, isi resepnya lewat tombol Resep agar biaya bahan dan laba produk ini ikut terhitung. Untuk paket yang berisi beberapa produk lain, pakai tombol Isi paket.</Alert>}
        <div className="form-grid">
          <Field label="Nama produk" className="span-2">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
          </Field>
          <Field label="Kategori">
            <input className="input" list="kategori" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={60} />
            <datalist id="kategori">
              {CATEGORIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Harga (Rp)">
            <input className="input num" type="number" min="0" step="500" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
          <Field label="Unit kapasitas" hint="Berapa unit kapasitas yang dipakai satu produk ini. Isi 1 bila belum ada aturan khusus.">
            <input className="input num" type="number" min="1" step="1" value={units} onChange={(e) => setUnits(e.target.value)} />
          </Field>
          <Field label="Status">
            <select className="select" value={active ? 'ya' : 'tidak'} onChange={(e) => setActive(e.target.value === 'ya')}>
              <option value="ya">Dijual</option>
              <option value="tidak">Tidak dijual</option>
            </select>
          </Field>
          <Field label="Catatan daya tahan (opsional)" className="span-2">
            <input className="input" value={shelf} onChange={(e) => setShelf(e.target.value)} maxLength={300} placeholder="Contoh: Suhu ruang kurang dari 24 jam, kulkas 3 hari" />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
