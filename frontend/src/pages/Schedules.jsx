import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { del, get, post, put } from '../api.js';
import { useFetch } from '../hooks.js';
import { Alert, CapacityBar, ConfirmDialog, EmptyState, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../ui.jsx';
import { PREP_LABEL, addDays, formatDate, formatDay } from '../format.js';

export default function SchedulesPage() {
  const toast = useToast();
  const [showPast, setShowPast] = useState(false);
  const { data, error, loading, reload } = useFetch(() => get('/api/schedules', { upcoming: showPast ? 'false' : 'true' }), [showPast]);
  const [form, setForm] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  async function toggleOpen(s) {
    try {
      await put(`/api/schedules/${s.id}`, { is_open: !s.is_open });
      toast.success(`Jadwal ${formatDay(s.delivery_date)} ${s.is_open ? 'ditutup' : 'dibuka'}`);
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function remove(s) {
    try {
      await del(`/api/schedules/${s.id}`);
      toast.success('Jadwal dihapus');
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
        title="Jadwal kirim"
        subtitle="Tiap tanggal kirim punya kapasitas. Pesanan yang melebihi sisa kapasitas akan ditolak dan ditawarkan tanggal lain."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setForm({ schedule: null })}>
            <Plus size={18} /> Tambah jadwal
          </button>
        }
      />
      <div className="filters">
        <label className="check">
          <input type="checkbox" checked={showPast} onChange={(e) => setShowPast(e.target.checked)} />
          Tampilkan jadwal yang sudah lewat
        </label>
      </div>
      <ErrorBox error={error} onRetry={reload} />
      {!data && loading ? (
        <Loading />
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState title="Belum ada jadwal kirim" text="Tambahkan tanggal kirim beserta kapasitas produksinya." />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table rtable">
            <thead>
              <tr>
                <th>Tanggal kirim</th>
                <th>Kapasitas</th>
                <th>Pesanan</th>
                <th>Persiapan H-2</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.map((s) => (
                <tr key={s.id} className={s.prep_status === 'lewat' ? 'is-muted' : ''}>
                  <td data-label="Tanggal kirim" className="nowrap">
                    <div>
                      <strong>{formatDate(s.delivery_date)}</strong>
                      {s.label && <div className="small muted">{s.label}</div>}
                    </div>
                  </td>
                  <td data-label="Kapasitas">
                    <CapacityBar used={s.used} capacity={s.capacity} />
                  </td>
                  <td data-label="Pesanan" className="num">
                    {s.order_count}
                  </td>
                  <td data-label="Persiapan H-2">
                    <div>
                      {s.prep_status === 'hari_ini' || s.prep_status === 'berjalan' ? (
                        <span className="badge prep plain">{PREP_LABEL[s.prep_status]}</span>
                      ) : (
                        <span className="small">{PREP_LABEL[s.prep_status]}</span>
                      )}
                      <div className="small muted">Mulai {formatDay(s.prep_date)}</div>
                    </div>
                  </td>
                  <td data-label="Status">
                    <span className={`badge ${s.is_open ? 'good' : 'low'}`}>{s.is_open ? 'Terbuka' : 'Ditutup'}</span>
                  </td>
                  <td data-label="">
                    <div className="row-actions">
                      <Link className="btn btn-sm" to={`/produksi?date=${s.delivery_date}`}>
                        Rekap
                      </Link>
                      <button type="button" className="btn btn-sm" onClick={() => toggleOpen(s)}>
                        {s.is_open ? 'Tutup' : 'Buka'}
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => setForm({ schedule: s })} aria-label={`Ubah jadwal ${formatDay(s.delivery_date)}`}>
                        <Pencil size={14} />
                      </button>
                      {s.order_count === 0 && (
                        <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(s)} aria-label={`Hapus jadwal ${formatDay(s.delivery_date)}`}>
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

      {form && (
        <ScheduleForm
          schedule={form.schedule}
          onClose={() => setForm(null)}
          onSaved={() => {
            toast.success(form.schedule ? 'Jadwal diperbarui' : 'Jadwal ditambahkan');
            setForm(null);
            reload();
          }}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          danger
          title="Hapus jadwal?"
          message={`Jadwal ${formatDate(confirmDelete.delivery_date)} akan dihapus. Jadwal yang sudah punya pesanan tidak bisa dihapus, hanya ditutup.`}
          confirmLabel="Hapus jadwal"
          onConfirm={() => remove(confirmDelete)}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </>
  );
}

function ScheduleForm({ schedule, onClose, onSaved }) {
  const isEdit = Boolean(schedule);
  const [date, setDate] = useState(schedule?.delivery_date ?? '');
  const [capacity, setCapacity] = useState(schedule?.capacity ?? 40);
  const [label, setLabel] = useState(schedule?.label ?? '');
  const [note, setNote] = useState(schedule?.note ?? '');
  const [isOpen, setIsOpen] = useState(schedule?.is_open ?? true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const cap = Number(capacity);
    if (!isEdit && !date) return setError({ message: 'Tanggal kirim wajib diisi' });
    if (!Number.isInteger(cap) || cap < 1) return setError({ message: 'Kapasitas harus bilangan bulat minimal 1' });
    setSaving(true);
    try {
      if (isEdit) await put(`/api/schedules/${schedule.id}`, { capacity: cap, label: label.trim() || null, note: note.trim() || null, is_open: isOpen });
      else await post('/api/schedules', { delivery_date: date, capacity: cap, label: label.trim() || null, note: note.trim() || null, is_open: isOpen });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isEdit ? `Ubah jadwal ${formatDay(schedule.delivery_date)}` : 'Tambah jadwal kirim'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="schedule-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan'}
          </button>
        </>
      }
    >
      <form id="schedule-form" className="stack" onSubmit={submit} noValidate>
        {error && <Alert kind="error">{error.message}</Alert>}
        <div className="form-grid">
          <Field label="Tanggal kirim" hint={!isEdit && date ? `Persiapan mulai ${formatDay(addDays(date, -2))} (H-2)` : undefined}>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={isEdit} />
          </Field>
          <Field label="Kapasitas (unit)" hint={isEdit ? `Sudah terpakai ${schedule.used} unit` : 'Satu unit sama dengan satu produk, kecuali produk diatur lain'}>
            <input className="input num" type="number" min="1" step="1" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
          </Field>
          <Field label="Label (opsional)">
            <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="Contoh: Batch Selasa" />
          </Field>
          <Field label="Status">
            <select className="select" value={isOpen ? 'buka' : 'tutup'} onChange={(e) => setIsOpen(e.target.value === 'buka')}>
              <option value="buka">Terbuka untuk pesanan baru</option>
              <option value="tutup">Ditutup</option>
            </select>
          </Field>
          <Field label="Catatan (opsional)" className="span-2">
            <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
