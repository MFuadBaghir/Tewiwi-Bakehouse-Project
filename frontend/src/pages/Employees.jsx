import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2, Users } from 'lucide-react';
import { del, get, post, put } from '../api.js';
import { useFetch } from '../hooks.js';
import { Alert, ConfirmDialog, EmptyState, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../ui.jsx';
import { PAY_TYPE_LABEL, formatDate, rateText, rupiah, todayLocal } from '../format.js';

const POSITIONS = ['Baker', 'Packing dan pengiriman', 'Admin pesanan', 'Kurir', 'Staf'];

export default function EmployeesPage() {
  const toast = useToast();
  const { data, error, loading, reload } = useFetch(() => get('/api/employees'), []);
  const [showInactive, setShowInactive] = useState(false);
  const [form, setForm] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  async function remove(e) {
    try {
      await del(`/api/employees/${e.id}`);
      toast.success(`${e.name} dihapus`);
      setConfirmDelete(null);
      reload();
    } catch (err) {
      setConfirmDelete(null);
      toast.error(err.message);
    }
  }

  const all = data ?? [];
  const active = all.filter((e) => e.is_active);
  const list = showInactive ? all : active;
  const monthlyTotal = active.filter((e) => e.pay_type === 'bulanan').reduce((s, e) => s + e.pay_rate, 0);
  const dailyCount = active.filter((e) => e.pay_type === 'harian').length;

  return (
    <>
      <PageHeader
        title="Karyawan"
        subtitle="Data karyawan dan tarif gajinya. Halaman ini hanya bisa dibuka oleh akun owner. Jangan isi nomor rekening, telepon, atau alamat."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setForm({ employee: null })}>
            <Plus size={18} /> Tambah karyawan
          </button>
        }
      />

      <div className="grid grid-stats">
        <div className="card stat">
          <div className="label">
            <Users size={16} /> Karyawan aktif
          </div>
          <div className="value num">{active.length}</div>
          <div className="hint">{all.length - active.length} nonaktif</div>
        </div>
        <div className="card stat tint-sky">
          <div className="label">Gaji bulanan tetap</div>
          <div className="value num">{rupiah(monthlyTotal)}</div>
          <div className="hint">Jumlah gaji pokok karyawan bulanan yang aktif</div>
        </div>
        <div className="card stat tint-toast">
          <div className="label">Karyawan harian</div>
          <div className="value num">{dailyCount}</div>
          <div className="hint">Dibayar sesuai jumlah hari kerja tiap bulan</div>
        </div>
      </div>

      <div className="filters">
        <label className="check">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
          Tampilkan karyawan nonaktif
        </label>
      </div>

      <ErrorBox error={error} onRetry={reload} />
      {!data && loading ? (
        <Loading />
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState
            title="Belum ada karyawan"
            text="Tambahkan karyawan agar slip gaji bulanan bisa dibuat."
            action={
              <button type="button" className="btn btn-primary" onClick={() => setForm({ employee: null })}>
                <Plus size={18} /> Tambah karyawan
              </button>
            }
          />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table rtable">
            <thead>
              <tr>
                <th>Karyawan</th>
                <th>Jenis gaji</th>
                <th className="right">Tarif</th>
                <th>Mulai bekerja</th>
                <th>Status</th>
                <th className="right">Slip</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className={e.is_active ? '' : 'is-muted'}>
                  <td data-label="Karyawan">
                    <div>
                      <strong>{e.name}</strong>
                      <div className="small muted">{e.position}</div>
                    </div>
                  </td>
                  <td data-label="Jenis gaji">
                    <span className="badge neutral plain">{PAY_TYPE_LABEL[e.pay_type]}</span>
                  </td>
                  <td data-label="Tarif" className="right num nowrap">
                    <div>
                      <strong>{rupiah(e.pay_rate)}</strong>
                      <div className="small muted">{e.pay_type === 'harian' ? 'per hari' : 'per bulan'}</div>
                    </div>
                  </td>
                  <td data-label="Mulai bekerja" className="nowrap">
                    <div>
                      {formatDate(e.joined_on)}
                      {e.ended_on && <div className="small muted">Berhenti {formatDate(e.ended_on)}</div>}
                    </div>
                  </td>
                  <td data-label="Status">
                    <span className={`badge ${e.is_active ? 'good' : 'neutral'}`}>{e.is_active ? 'Aktif' : 'Nonaktif'}</span>
                  </td>
                  <td data-label="Slip" className="right num">
                    {e.payroll_count}
                  </td>
                  <td data-label="">
                    <div className="row-actions">
                      <button type="button" className="btn btn-sm" onClick={() => setForm({ employee: e })} aria-label={`Ubah ${e.name}`}>
                        <Pencil size={14} />
                      </button>
                      {e.payroll_count === 0 && (
                        <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(e)} aria-label={`Hapus ${e.name}`}>
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small" style={{ marginTop: 12 }}>
        Mengubah tarif hanya berlaku untuk slip yang dibuat sesudahnya. Slip yang sudah dibuat tetap memakai tarif lama. Slip dibuat dan dibayar di halaman <Link to="/gaji">Penggajian</Link>.
      </p>

      {form && (
        <EmployeeForm
          employee={form.employee}
          onClose={() => setForm(null)}
          onSaved={() => {
            toast.success(form.employee ? 'Data karyawan diperbarui' : 'Karyawan ditambahkan');
            setForm(null);
            reload();
          }}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          danger
          title={`Hapus ${confirmDelete.name}?`}
          message="Karyawan yang belum punya slip gaji bisa dihapus. Bila karyawan sudah berhenti, lebih baik dinonaktifkan agar riwayat gajinya tetap ada."
          confirmLabel="Hapus karyawan"
          onConfirm={() => remove(confirmDelete)}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </>
  );
}

function EmployeeForm({ employee, onClose, onSaved }) {
  const isEdit = Boolean(employee);
  const [name, setName] = useState(employee?.name ?? '');
  const [position, setPosition] = useState(employee?.position ?? '');
  const [payType, setPayType] = useState(employee?.pay_type ?? 'bulanan');
  const [rate, setRate] = useState(employee?.pay_rate ?? '');
  const [joined, setJoined] = useState(employee?.joined_on ?? todayLocal());
  const [ended, setEnded] = useState(employee?.ended_on ?? '');
  const [active, setActive] = useState(employee?.is_active ?? true);
  const [note, setNote] = useState(employee?.note ?? '');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const r = Number(rate);
    if (!name.trim()) return setError({ message: 'Nama karyawan wajib diisi' });
    if (rate === '' || !Number.isInteger(r) || r < 0) return setError({ message: 'Nominal gaji harus bilangan bulat dalam rupiah' });
    if (!joined) return setError({ message: 'Tanggal mulai bekerja wajib diisi' });
    if (ended && ended < joined) return setError({ message: 'Tanggal berhenti tidak boleh sebelum tanggal masuk' });
    const body = {
      name: name.trim(),
      position: position.trim() || 'Staf',
      pay_type: payType,
      pay_rate: r,
      joined_on: joined,
      ended_on: ended || null,
      is_active: active,
      note: note.trim() || null,
    };
    setSaving(true);
    try {
      if (isEdit) await put(`/api/employees/${employee.id}`, body);
      else await post('/api/employees', body);
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isEdit ? `Ubah ${employee.name}` : 'Tambah karyawan'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="employee-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </button>
        </>
      }
    >
      <form id="employee-form" className="stack" onSubmit={submit} noValidate>
        {error && <Alert kind="error">{error.message}</Alert>}
        {isEdit && employee.pay_rate !== Number(rate) && rate !== '' && (
          <Alert kind="info">Tarif baru berlaku untuk slip yang dibuat setelah ini. Slip lama tidak berubah.</Alert>
        )}
        <div className="form-grid">
          <Field label="Nama karyawan" hint="Nama panggilan sudah cukup.">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Field>
          <Field label="Jabatan">
            <input className="input" list="jabatan" value={position} onChange={(e) => setPosition(e.target.value)} maxLength={60} placeholder="Contoh: Baker" />
            <datalist id="jabatan">
              {POSITIONS.map((p) => (
                <option key={p} value={p} />
              ))}
            </datalist>
          </Field>
          <Field label="Jenis gaji">
            <select className="select" value={payType} onChange={(e) => setPayType(e.target.value)}>
              <option value="bulanan">Bulanan (gaji tetap per bulan)</option>
              <option value="harian">Harian (upah dikali hari kerja)</option>
            </select>
          </Field>
          <Field label={payType === 'harian' ? 'Upah per hari (Rp)' : 'Gaji per bulan (Rp)'}>
            <input className="input num" type="number" min="0" step="1000" inputMode="numeric" value={rate} onChange={(e) => setRate(e.target.value)} />
          </Field>
          <Field label="Mulai bekerja">
            <input className="input" type="date" value={joined} onChange={(e) => setJoined(e.target.value)} />
          </Field>
          <Field label="Status">
            <select className="select" value={active ? 'ya' : 'tidak'} onChange={(e) => setActive(e.target.value === 'ya')}>
              <option value="ya">Aktif</option>
              <option value="tidak">Nonaktif</option>
            </select>
          </Field>
          {isEdit && (
            <Field label="Tanggal berhenti (opsional)" className="span-2" hint="Karyawan yang berhenti tidak dibuatkan slip untuk bulan sesudahnya.">
              <input className="input" type="date" value={ended} onChange={(e) => setEnded(e.target.value)} />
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
