import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { del, get, post, put } from '../api.js';
import { useFetch } from '../hooks.js';
import { Alert, ConfirmDialog, EmptyState, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../ui.jsx';
import { rupiah } from '../format.js';

const CATEGORIES = ['Soft sourdough', 'Salt bread', 'Loaf', 'Brownies', 'Paket', 'Lainnya'];

export default function ProductsPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useFetch(() => get('/api/products'), []);
  const [form, setForm] = useState(null);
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
  return (
    <>
      <PageHeader
        title="Produk"
        subtitle="Harga di sini dipakai untuk pesanan baru. Pesanan lama tetap memakai harga saat dicatat, jadi omzet lama tidak berubah."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setForm({ product: null })}>
            <Plus size={18} /> Tambah produk
          </button>
        }
      />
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
                <th>Kategori</th>
                <th className="right">Harga</th>
                <th className="right">Unit kapasitas</th>
                <th>Daya tahan</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id} className={p.is_active ? '' : 'is-muted'}>
                  <td data-label="Produk">
                    <strong>{p.name}</strong>
                  </td>
                  <td data-label="Kategori">{p.category}</td>
                  <td data-label="Harga" className="right num nowrap">
                    {rupiah(p.price)}
                  </td>
                  <td data-label="Unit kapasitas" className="right num">
                    {p.capacity_units}
                  </td>
                  <td data-label="Daya tahan" className="small" style={{ maxWidth: 260 }}>
                    {p.shelf_life_note ?? '-'}
                  </td>
                  <td data-label="Status">
                    <button type="button" className={`badge ${p.is_active ? 'good' : 'neutral'}`} style={{ border: 0, cursor: 'pointer' }} onClick={() => toggleActive(p)} title="Klik untuk mengubah status">
                      {p.is_active ? 'Dijual' : 'Tidak dijual'}
                    </button>
                  </td>
                  <td data-label="">
                    <div className="row-actions">
                      <button type="button" className="btn btn-sm" onClick={() => setForm({ product: p })} aria-label={`Ubah ${p.name}`}>
                        <Pencil size={14} />
                      </button>
                      <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(p)} aria-label={`Hapus ${p.name}`}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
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
      {confirmDelete && (
        <ConfirmDialog
          danger
          title={`Hapus ${confirmDelete.name}?`}
          message="Produk yang sudah dipakai pada pesanan tidak bisa dihapus. Nonaktifkan saja agar tidak muncul saat mencatat pesanan."
          confirmLabel="Hapus produk"
          onConfirm={() => remove(confirmDelete)}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </>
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
