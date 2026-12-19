import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCheck, FilePlus2, Info, RotateCcw, Trash2 } from 'lucide-react';
import { del, get, post, put } from '../api.js';
import { useFetch } from '../hooks.js';
import { Alert, ConfirmDialog, EmptyState, ErrorBox, Field, Loading, Modal, PageHeader, useToast } from '../ui.jsx';
import { PAY_TYPE_LABEL, currentPeriodLocal, formatDate, periodLabel, recentPeriods, rupiah, todayLocal } from '../format.js';

const netOf = (e) => (e.pay_type === 'harian' ? e.pay_rate * e.days_worked : e.pay_rate) + e.allowance + e.bonus - e.deduction;
const toInt = (v) => (v === '' || v === null || v === undefined ? 0 : Number(v));

export default function PayrollPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const current = currentPeriodLocal();
  const period = params.get('period') ?? current;
  const options = useMemo(() => {
    const list = recentPeriods(12, current);
    return list.includes(period) ? list : [...list, period].sort().reverse();
  }, [current, period]);

  const { data, error, loading, reload } = useFetch(() => get('/api/payroll', { period }), [period]);
  const [edit, setEdit] = useState(null);
  const [pay, setPay] = useState(null); // { entry } atau { all: true }
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [busy, setBusy] = useState(false);

  const entries = data?.entries ?? [];
  const missing = data?.missing ?? [];
  const summary = data?.summary;
  const payable = entries.filter((e) => e.status === 'draft' && e.net_amount > 0);

  async function generate() {
    setBusy(true);
    try {
      const r = await post('/api/payroll/generate', { period });
      toast.success(`${r.created} slip gaji dibuat untuk ${periodLabel(period)}`);
      reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function reopen(entry) {
    try {
      await post(`/api/payroll/${entry.id}/reopen`);
      toast.success(`Slip ${entry.employee_name} dibuka kembali`);
      reload();
    } catch (err) {
      toast.error(err.message);
    }
  }

  async function removeEntry(entry) {
    try {
      await del(`/api/payroll/${entry.id}`);
      toast.success('Slip dihapus');
      setConfirmDelete(null);
      reload();
    } catch (err) {
      setConfirmDelete(null);
      toast.error(err.message);
    }
  }

  const ratioText = summary && summary.count > 0 && summary.payroll_ratio !== null ? `${String(summary.payroll_ratio).replace('.', ',')}%` : '-';

  return (
    <>
      <PageHeader
        title="Penggajian"
        subtitle="Slip gaji per bulan. Gaji bulanan tetap, gaji harian dihitung dari hari kerja. Slip yang sudah dibayar terkunci supaya catatannya tidak berubah diam-diam."
        actions={
          <button type="button" className="btn btn-primary" disabled={payable.length === 0} onClick={() => setPay({ all: true })}>
            <CheckCheck size={18} /> Tandai semua dibayar
          </button>
        }
      />

      <div className="filters">
        <Field label="Periode gaji">
          <select className="select" value={period} onChange={(e) => setParams({ period: e.target.value }, { replace: true })}>
            {options.map((p) => (
              <option key={p} value={p}>
                {periodLabel(p)}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <ErrorBox error={error} onRetry={reload} />
      {!data && loading && <Loading />}

      {data && (
        <div className="stack">
          {missing.length > 0 && (
            <Alert
              kind="warn"
              actions={
                <button type="button" className="btn btn-sm btn-toast" disabled={busy} onClick={generate}>
                  <FilePlus2 size={15} /> Buat slip gaji
                </button>
              }
            >
              <strong>{missing.length} karyawan belum dibuatkan slip untuk {periodLabel(period)}:</strong>
              <div className="small">{missing.map((m) => m.name).join(', ')}</div>
            </Alert>
          )}

          <div className="grid grid-stats" style={{ marginBottom: 0 }}>
            <div className="card stat">
              <div className="label">Total gaji</div>
              <div className="value num">{rupiah(summary.total_net)}</div>
              <div className="hint">{summary.count} slip</div>
            </div>
            <div className="card stat tint-sky">
              <div className="label">Sudah dibayar</div>
              <div className="value num">{rupiah(summary.paid_total)}</div>
              <div className="hint">{summary.paid_count} slip</div>
            </div>
            <div className="card stat tint-toast">
              <div className="label">Belum dibayar</div>
              <div className="value num">{rupiah(summary.unpaid_total)}</div>
              <div className="hint">{summary.draft_count} slip</div>
            </div>
            <div className="card stat">
              <div className="label">Terhadap estimasi omzet</div>
              <div className="value num">{ratioText}</div>
              <div className="hint">
                {summary.estimated_revenue > 0 ? `Estimasi omzet ${rupiah(summary.estimated_revenue)}.` : 'Belum ada estimasi omzet pada bulan ini.'} Perbandingan kasar, bukan laba.
              </div>
            </div>
            <div className="card stat">
              <div className="label">Estimasi laba bulan ini</div>
              <div className={`value num ${summary.net_profit < 0 ? 'neg' : ''}`}>{rupiah(summary.net_profit)}</div>
              <div className="hint">
                Laba kotor {rupiah(summary.gross_profit)} dikurangi gaji {rupiah(summary.total_net)}.{summary.cost_complete ? '' : ' Biaya bahan belum lengkap.'} <Link to="/omzet">Lihat rincian</Link>
              </div>
            </div>
          </div>

          {entries.length === 0 ? (
            <div className="card">
              <EmptyState
                title={missing.length > 0 ? 'Slip gaji belum dibuat' : 'Belum ada karyawan untuk periode ini'}
                text={
                  missing.length > 0
                    ? 'Buat slip untuk semua karyawan aktif sekaligus, lalu isi hari kerja, tunjangan, bonus, atau potongan.'
                    : 'Tambahkan karyawan aktif yang sudah mulai bekerja pada periode ini.'
                }
                action={
                  missing.length > 0 ? (
                    <button type="button" className="btn btn-primary" disabled={busy} onClick={generate}>
                      <FilePlus2 size={18} /> Buat slip gaji
                    </button>
                  ) : (
                    <Link className="btn btn-primary" to="/karyawan">
                      Ke halaman karyawan
                    </Link>
                  )
                }
              />
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table compact rtable">
                <thead>
                  <tr>
                    <th>Karyawan</th>
                    <th className="right">Gaji pokok</th>
                    <th>Tambahan dan potongan</th>
                    <th className="right">Total diterima</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id}>
                      <td data-label="Karyawan">
                        <div>
                          <strong>{e.employee_name}</strong>
                          <div className="small muted">{e.position}</div>
                          {e.note && <div className="small muted">Catatan: {e.note}</div>}
                        </div>
                      </td>
                      <td data-label="Gaji pokok" className="right num nowrap">
                        <div>
                          {rupiah(e.base_amount)}
                          <div className="small muted">{e.pay_type === 'harian' ? `${e.days_worked} hari x ${rupiah(e.pay_rate)}` : PAY_TYPE_LABEL[e.pay_type]}</div>
                        </div>
                      </td>
                      <td data-label="Tambahan dan potongan" className="small">
                        {e.allowance + e.bonus + e.deduction === 0 ? (
                          <span className="muted">-</span>
                        ) : (
                          <ul className="adjust num">
                            {e.allowance > 0 && <li>Tunjangan +{rupiah(e.allowance)}</li>}
                            {e.bonus > 0 && <li>Bonus atau komisi +{rupiah(e.bonus)}</li>}
                            {e.deduction > 0 && <li>Potongan -{rupiah(e.deduction)}</li>}
                          </ul>
                        )}
                      </td>
                      <td data-label="Total diterima" className="right num nowrap">
                        <strong style={{ fontSize: 16 }}>{rupiah(e.net_amount)}</strong>
                      </td>
                      <td data-label="Status">
                        <div>
                          <span className={`badge ${e.status === 'dibayar' ? 'st-selesai' : 'st-menunggu'}`}>{e.status === 'dibayar' ? 'Dibayar' : 'Belum dibayar'}</span>
                          {e.paid_on && <div className="small muted">{formatDate(e.paid_on)}</div>}
                        </div>
                      </td>
                      <td data-label="">
                        <div className="row-actions">
                          {e.status === 'draft' ? (
                            <>
                              <button type="button" className="btn btn-sm" onClick={() => setEdit(e)}>
                                Ubah
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-primary"
                                disabled={e.net_amount <= 0}
                                title={e.net_amount <= 0 ? 'Isi hari kerja atau komponen gaji dahulu' : undefined}
                                onClick={() => setPay({ entry: e })}
                              >
                                Bayar
                              </button>
                              <button type="button" className="btn btn-sm btn-danger" onClick={() => setConfirmDelete(e)} aria-label={`Hapus slip ${e.employee_name}`}>
                                <Trash2 size={14} />
                              </button>
                            </>
                          ) : (
                            <button type="button" className="btn btn-sm" onClick={() => reopen(e)}>
                              <RotateCcw size={14} /> Buka kembali
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td data-label="Total" colSpan={3}>
                      Total {summary.count} slip
                    </td>
                    <td data-label="Total diterima" className="right num">
                      {rupiah(summary.total_net)}
                    </td>
                    <td data-label="" />
                    <td data-label="" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          <p className="muted small">
            <Info size={14} style={{ verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />
            Komisi diisi manual pada kolom bonus atau komisi karena aturan komisi Tewiwi belum dikonfirmasi. Slip memakai tarif saat slip dibuat, jadi mengubah tarif karyawan tidak mengubah slip lama.
          </p>
        </div>
      )}

      {edit && (
        <EntryForm
          entry={edit}
          onClose={() => setEdit(null)}
          onSaved={() => {
            toast.success(`Slip ${edit.employee_name} diperbarui`);
            setEdit(null);
            reload();
          }}
        />
      )}
      {pay && (
        <PayDialog
          title={pay.all ? `Tandai ${payable.length} slip dibayar` : `Tandai slip ${pay.entry.employee_name} dibayar`}
          description={
            pay.all
              ? `Semua slip ${periodLabel(period)} yang belum dibayar dan totalnya lebih dari Rp0 akan ditandai dibayar sebesar ${rupiah(payable.reduce((s, e) => s + e.net_amount, 0))}.`
              : `Total ${rupiah(pay.entry.net_amount)} untuk ${periodLabel(period)}. Setelah dibayar, slip terkunci.`
          }
          onClose={() => setPay(null)}
          onConfirm={async (paidOn) => {
            if (pay.all) {
              const r = await post('/api/payroll/pay-all', { period, paid_on: paidOn });
              toast.success(`${r.paid} slip ditandai dibayar${r.skipped ? `, ${r.skipped} dilewati karena totalnya Rp0` : ''}`);
            } else {
              await post(`/api/payroll/${pay.entry.id}/pay`, { paid_on: paidOn });
              toast.success(`Slip ${pay.entry.employee_name} ditandai dibayar`);
            }
            setPay(null);
            reload();
          }}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          danger
          title={`Hapus slip ${confirmDelete.employee_name}?`}
          message="Slip yang belum dibayar akan dihapus. Anda bisa membuatnya lagi dengan tombol Buat slip gaji."
          confirmLabel="Hapus slip"
          onConfirm={() => removeEntry(confirmDelete)}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </>
  );
}

function PayDialog({ title, description, onClose, onConfirm }) {
  const [date, setDate] = useState(todayLocal());
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onConfirm(date);
    } catch (err) {
      setError(err);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            Batal
          </button>
          <button type="submit" form="pay-form" className="btn btn-primary" disabled={saving || !date}>
            {saving ? 'Menyimpan...' : 'Tandai dibayar'}
          </button>
        </>
      }
    >
      <form id="pay-form" className="stack" onSubmit={submit}>
        {error && <Alert kind="error">{error.message}</Alert>}
        <p>{description}</p>
        <Field label="Tanggal pembayaran">
          <input className="input" type="date" value={date} max={todayLocal()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <p className="muted small">Aplikasi ini hanya mencatat. Uangnya dibayarkan di luar aplikasi.</p>
      </form>
    </Modal>
  );
}

function EntryForm({ entry, onClose, onSaved }) {
  const daily = entry.pay_type === 'harian';
  const [days, setDays] = useState(entry.days_worked);
  const [allowance, setAllowance] = useState(entry.allowance);
  const [bonus, setBonus] = useState(entry.bonus);
  const [deduction, setDeduction] = useState(entry.deduction);
  const [note, setNote] = useState(entry.note ?? '');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const draft = { ...entry, days_worked: toInt(days), allowance: toInt(allowance), bonus: toInt(bonus), deduction: toInt(deduction) };
  const base = daily ? draft.pay_rate * draft.days_worked : draft.pay_rate;
  const net = netOf(draft);

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const values = [days, allowance, bonus, deduction].map(toInt);
    if (values.some((v) => !Number.isInteger(v) || v < 0)) return setError({ message: 'Semua angka harus bilangan bulat dan tidak boleh negatif' });
    if (net < 0) return setError({ message: 'Potongan melebihi total pendapatan' });
    setSaving(true);
    try {
      await put(`/api/payroll/${entry.id}`, {
        ...(daily ? { days_worked: toInt(days) } : {}),
        allowance: toInt(allowance),
        bonus: toInt(bonus),
        deduction: toInt(deduction),
        note: note.trim() || null,
      });
      onSaved();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  const money = (label, value, setter, hint) => (
    <Field label={label} hint={hint}>
      <input className="input num" type="number" min="0" step="1000" inputMode="numeric" value={value} onChange={(e) => setter(e.target.value)} />
    </Field>
  );

  return (
    <Modal
      title={`Slip ${entry.employee_name}, ${periodLabel(entry.period)}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="entry-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Menyimpan...' : 'Simpan slip'}
          </button>
        </>
      }
    >
      <form id="entry-form" className="stack" onSubmit={submit} noValidate>
        {error && <Alert kind="error">{error.message}</Alert>}
        <p className="muted">
          {entry.position}. {daily ? `Upah harian ${rupiah(entry.pay_rate)}.` : `Gaji bulanan ${rupiah(entry.pay_rate)}.`}
        </p>
        <div className="form-grid">
          {daily && (
            <Field label="Hari kerja" className="span-2" hint="Jumlah hari masuk pada bulan ini.">
              <input className="input num" type="number" min="0" max="31" step="1" inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />
            </Field>
          )}
          {money('Tunjangan (Rp)', allowance, setAllowance, 'Contoh: uang makan atau transport')}
          {money('Bonus atau komisi (Rp)', bonus, setBonus, 'Diisi manual')}
          {money('Potongan (Rp)', deduction, setDeduction, 'Contoh: kasbon atau izin')}
          <Field label="Catatan (opsional)">
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
          </Field>
        </div>
        <div>
          <ul className="lines">
            <li>
              <span>{daily ? `Gaji pokok (${draft.days_worked} hari x ${rupiah(entry.pay_rate)})` : 'Gaji pokok'}</span>
              <span className="num">{rupiah(base)}</span>
            </li>
            <li>
              <span>Tunjangan</span>
              <span className="num">{rupiah(draft.allowance)}</span>
            </li>
            <li>
              <span>Bonus atau komisi</span>
              <span className="num">{rupiah(draft.bonus)}</span>
            </li>
            <li>
              <span>Potongan</span>
              <span className="num">{draft.deduction > 0 ? '-' : ''}{rupiah(draft.deduction)}</span>
            </li>
          </ul>
          <div className="total-row">
            <span>Total diterima</span>
            <span className="amount num" style={net < 0 ? { color: 'var(--danger)' } : undefined}>
              {rupiah(net)}
            </span>
          </div>
        </div>
      </form>
    </Modal>
  );
}
