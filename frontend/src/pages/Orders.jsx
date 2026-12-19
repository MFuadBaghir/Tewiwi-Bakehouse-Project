import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Plus, Search, Trash2, XCircle } from 'lucide-react';
import { get, patch, post, put } from '../api.js';
import { useDebounced, useFetch } from '../hooks.js';
import { Alert, ConfirmDialog, Drawer, EmptyState, ErrorBox, Field, Loading, Modal, PageHeader, StatusBadge, useToast } from '../ui.jsx';
import { CHANNEL_LABEL, EDITABLE, NEXT_ACTION_LABEL, STATUS_LABEL, TRANSITIONS, formatDate, formatDateTime, rupiah } from '../format.js';

const itemsSummary = (items) => items.map((i) => `${i.quantity} ${i.product_name}`).join(', ');

export default function OrdersPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const scheduleId = params.get('jadwal') ?? '';
  const [q, setQ] = useState('');
  const dq = useDebounced(q);

  const orders = useFetch(() => get('/api/orders', { status, schedule_id: scheduleId, q: dq }), [status, scheduleId, dq]);
  const schedules = useFetch(() => get('/api/schedules'), []);
  const products = useFetch(() => get('/api/products', { active: 'true' }), []);

  const [selectedId, setSelectedId] = useState(null);
  const [form, setForm] = useState(null); // { order | null }
  const [confirmCancel, setConfirmCancel] = useState(null);
  const [busy, setBusy] = useState(false);

  const selected = useMemo(() => orders.data?.find((o) => o.id === selectedId) ?? null, [orders.data, selectedId]);

  function setFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  async function advance(order, next) {
    setBusy(true);
    try {
      await patch(`/api/orders/${order.id}/status`, { status: next });
      toast.success(`${order.code} sekarang berstatus ${STATUS_LABEL[next].toLowerCase()}`);
      orders.reload();
      schedules.reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function cancel(order) {
    setBusy(true);
    try {
      await post(`/api/orders/${order.id}/cancel`);
      toast.success(`${order.code} dibatalkan. Kapasitas jadwal dikembalikan.`);
      setConfirmCancel(null);
      orders.reload();
      schedules.reload();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  }

  const list = orders.data ?? [];

  return (
    <>
      <PageHeader
        title="Pesanan"
        subtitle="Catat pesanan dari Tally atau WhatsApp. Nilai pesanan dihitung otomatis dari harga satuan dan jumlah."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setForm({ order: null })}>
            <Plus size={18} /> Catat pesanan
          </button>
        }
      />

      <div className="filters">
        <Field label="Cari" className="grow">
          <span className="searchbox">
            <Search size={18} aria-hidden="true" />
            <input className="input" placeholder="Kode atau label pemesan" value={q} onChange={(e) => setQ(e.target.value)} />
          </span>
        </Field>
        <Field label="Status">
          <select className="select" value={status} onChange={(e) => setFilter('status', e.target.value)}>
            <option value="">Semua status</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Tanggal kirim">
          <select className="select" value={scheduleId} onChange={(e) => setFilter('jadwal', e.target.value)}>
            <option value="">Semua tanggal</option>
            {(schedules.data ?? [])
              .filter((s) => s.order_count > 0 || s.prep_status !== 'lewat')
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {formatDate(s.delivery_date)}
                </option>
              ))}
          </select>
        </Field>
      </div>

      <ErrorBox error={orders.error} onRetry={orders.reload} />

      {!orders.data && orders.loading ? (
        <Loading />
      ) : list.length === 0 ? (
        <div className="card">
          <EmptyState
            title="Belum ada pesanan yang cocok"
            text="Ubah filter atau catat pesanan baru."
            action={
              <button type="button" className="btn btn-primary" onClick={() => setForm({ order: null })}>
                <Plus size={18} /> Catat pesanan
              </button>
            }
          />
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table rtable">
            <thead>
              <tr>
                <th>Kode</th>
                <th>Pemesan</th>
                <th>Tanggal kirim</th>
                <th>Pesanan</th>
                <th className="right">Nilai</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {list.map((o) => (
                <tr
                  key={o.id}
                  className={`clickable ${o.status === 'dibatalkan' ? 'is-muted' : ''}`}
                  onClick={() => setSelectedId(o.id)}
                  onKeyDown={(e) => e.key === 'Enter' && setSelectedId(o.id)}
                  tabIndex={0}
                >
                  <td data-label="Kode" className="code">
                    {o.code}
                  </td>
                  <td data-label="Pemesan">
                    <div>
                      {o.customer_label}
                      <div className="small muted">{CHANNEL_LABEL[o.channel]}</div>
                    </div>
                  </td>
                  <td data-label="Tanggal kirim" className="nowrap">
                    {formatDate(o.delivery_date)}
                  </td>
                  <td data-label="Pesanan" style={{ maxWidth: 320 }}>
                    <span className="small">{itemsSummary(o.items)}</span>
                  </td>
                  <td data-label="Nilai" className="right num nowrap">
                    <strong>{rupiah(o.total_amount)}</strong>
                  </td>
                  <td data-label="Status">
                    <StatusBadge status={o.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <Drawer title={`Pesanan ${selected.code}`} onClose={() => setSelectedId(null)}>
          <div className="stack">
            <div className="spread">
              <StatusBadge status={selected.status} />
              <span className="muted small">Dicatat {formatDateTime(selected.created_at)}</span>
            </div>
            <dl className="kv">
              <dt>Pemesan</dt>
              <dd>{selected.customer_label}</dd>
              <dt>Kanal</dt>
              <dd>{CHANNEL_LABEL[selected.channel]}</dd>
              <dt>Tanggal kirim</dt>
              <dd>{formatDate(selected.delivery_date)}</dd>
              <dt>Unit kapasitas</dt>
              <dd className="num">{selected.total_units}</dd>
              {selected.notes && (
                <>
                  <dt>Catatan</dt>
                  <dd>{selected.notes}</dd>
                </>
              )}
            </dl>

            <div>
              <h3 style={{ fontSize: 18, marginBottom: 4 }}>Isi pesanan</h3>
              <ul className="lines">
                {selected.items.map((i) => (
                  <li key={i.id}>
                    <span>
                      {i.quantity} x {i.product_name}
                      <span className="muted small"> ({rupiah(i.unit_price)})</span>
                    </span>
                    <strong className="num">{rupiah(i.subtotal)}</strong>
                  </li>
                ))}
              </ul>
              <div className="total-row">
                <span>Nilai pesanan</span>
                <span className="amount num">{rupiah(selected.total_amount)}</span>
              </div>
            </div>

            {TRANSITIONS[selected.status].length === 0 ? (
              <Alert kind="info">
                {selected.status === 'dibatalkan'
                  ? 'Pesanan dibatalkan, tidak dihitung dalam kapasitas, produksi, maupun estimasi omzet.'
                  : 'Pesanan sudah selesai dan tidak dapat diubah.'}
              </Alert>
            ) : (
              <div className="stack">
                <div className="row">
                  {TRANSITIONS[selected.status]
                    .filter((s) => s !== 'dibatalkan')
                    .map((s) => (
                      <button key={s} type="button" className="btn btn-primary" disabled={busy} onClick={() => advance(selected, s)}>
                        {NEXT_ACTION_LABEL[s]}
                      </button>
                    ))}
                  {EDITABLE.includes(selected.status) && (
                    <button type="button" className="btn" onClick={() => setForm({ order: selected })}>
                      <Pencil size={16} /> Ubah
                    </button>
                  )}
                  <button type="button" className="btn btn-danger" onClick={() => setConfirmCancel(selected)}>
                    <XCircle size={16} /> Batalkan
                  </button>
                </div>
                {!EDITABLE.includes(selected.status) && (
                  <p className="muted small">Pesanan yang sudah diproduksi tidak dapat diubah isinya. Batalkan lalu catat ulang bila perlu.</p>
                )}
              </div>
            )}
          </div>
        </Drawer>
      )}

      {confirmCancel && (
        <ConfirmDialog
          danger
          busy={busy}
          title={`Batalkan ${confirmCancel.code}?`}
          message="Pesanan yang dibatalkan tidak dihitung lagi dalam kapasitas, rekap produksi, dan estimasi omzet. Tindakan ini tidak dapat dibatalkan."
          confirmLabel="Ya, batalkan pesanan"
          onConfirm={() => cancel(confirmCancel)}
          onClose={() => setConfirmCancel(null)}
        />
      )}

      {form && (
        <OrderForm
          order={form.order}
          schedules={schedules.data ?? []}
          products={products.data ?? []}
          onClose={() => setForm(null)}
          onSaved={(saved, wasEdit) => {
            setForm(null);
            setSelectedId(saved.id);
            toast.success(wasEdit ? `${saved.code} diperbarui` : `${saved.code} dicatat`);
            orders.reload();
            schedules.reload();
          }}
        />
      )}
    </>
  );
}

function OrderForm({ order, schedules, products, onClose, onSaved }) {
  const isEdit = Boolean(order);
  const [label, setLabel] = useState(order?.customer_label ?? '');
  const [channel, setChannel] = useState(order?.channel ?? 'tally');
  const [scheduleId, setScheduleId] = useState(order?.schedule_id ?? '');
  const [items, setItems] = useState(order ? order.items.map((i) => ({ product_id: i.product_id, quantity: i.quantity })) : [{ product_id: '', quantity: 1 }]);
  const [notes, setNotes] = useState(order?.notes ?? '');
  const [startStatus, setStartStatus] = useState('menunggu');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const storedPrice = useMemo(() => new Map((order?.items ?? []).map((i) => [i.product_id, i.unit_price])), [order]);

  const selectable = schedules.filter((s) => s.id === order?.schedule_id || (s.is_open && s.prep_status !== 'lewat'));
  const schedule = schedules.find((s) => s.id === Number(scheduleId));

  const lines = items
    .filter((i) => i.product_id)
    .map((i) => {
      const p = productMap.get(Number(i.product_id));
      const price = storedPrice.get(Number(i.product_id)) ?? p?.price ?? 0;
      const qty = Number(i.quantity) || 0;
      return { price, qty, units: qty * (p?.capacity_units ?? 1), subtotal: price * qty };
    });
  const total = lines.reduce((s, l) => s + l.subtotal, 0);
  const units = lines.reduce((s, l) => s + l.units, 0);
  const ownUnits = isEdit && schedule && schedule.id === order.schedule_id ? order.total_units : 0;
  const remaining = schedule ? schedule.remaining + ownUnits : null;
  const overCapacity = remaining !== null && units > remaining;

  function setItem(index, patchObj) {
    setItems((list) => list.map((it, i) => (i === index ? { ...it, ...patchObj } : it)));
    setError(null);
  }

  async function submit(e) {
    e.preventDefault();
    setError(null);
    const payloadItems = items.filter((i) => i.product_id).map((i) => ({ product_id: Number(i.product_id), quantity: Number(i.quantity) }));
    if (!label.trim()) return setError({ message: 'Label pemesan wajib diisi' });
    if (!scheduleId) return setError({ message: 'Pilih jadwal kirim' });
    if (payloadItems.length === 0) return setError({ message: 'Pilih minimal satu produk' });
    if (payloadItems.some((i) => !Number.isInteger(i.quantity) || i.quantity < 1)) return setError({ message: 'Jumlah tiap produk harus bilangan bulat minimal 1' });

    const body = { customer_label: label.trim(), channel, schedule_id: Number(scheduleId), items: payloadItems, notes: notes.trim() || null };
    setSaving(true);
    try {
      const saved = isEdit ? await put(`/api/orders/${order.id}`, body) : await post('/api/orders', { ...body, status: startStatus });
      onSaved(saved, isEdit);
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }

  const alternatives = error?.code === 'CAPACITY_EXCEEDED' ? error.details?.alternatives ?? [] : [];

  return (
    <Modal
      wide
      title={isEdit ? `Ubah ${order.code}` : 'Catat pesanan'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" form="order-form" className="btn btn-primary" disabled={saving}>
            {saving ? 'Menyimpan...' : isEdit ? 'Simpan perubahan' : 'Simpan pesanan'}
          </button>
        </>
      }
    >
      <form id="order-form" className="stack" onSubmit={submit} noValidate>
        {error && (
          <Alert
            kind={error.code === 'CAPACITY_EXCEEDED' ? 'warn' : 'error'}
            actions={alternatives.map((a) => (
              <button
                key={a.id}
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  setScheduleId(a.id);
                  setError(null);
                }}
              >
                Pindah ke {formatDate(a.delivery_date)} (sisa {a.remaining})
              </button>
            ))}
          >
            <strong>
              {error.code === 'CAPACITY_EXCEEDED' && error.details
                ? `Kapasitas jadwal ${formatDate(error.details.delivery_date)} tidak cukup: tersisa ${error.details.remaining}, dibutuhkan ${error.details.requested}`
                : error.message}
            </strong>
            {error.code === 'CAPACITY_EXCEEDED' && (
              <div className="small">{alternatives.length ? 'Pilih jadwal lain yang masih muat:' : 'Tidak ada jadwal terbuka lain yang cukup. Kurangi jumlah atau tambah jadwal.'}</div>
            )}
          </Alert>
        )}

        <div className="form-grid">
          <Field label="Label pemesan" hint="Gunakan nama panggilan atau nomor urut. Jangan isi nomor telepon atau alamat.">
            <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} placeholder="Contoh: Kak Rani (kantor)" />
          </Field>
          <Field label="Kanal pesanan">
            <select className="select" value={channel} onChange={(e) => setChannel(e.target.value)}>
              {Object.entries(CHANNEL_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Jadwal kirim" className="span-2">
            <select className="select" value={scheduleId} onChange={(e) => { setScheduleId(e.target.value); setError(null); }}>
              <option value="">Pilih tanggal kirim</option>
              {selectable.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatDate(s.delivery_date)} (sisa {s.remaining + (s.id === order?.schedule_id ? order.total_units : 0)} dari {s.capacity})
                  {!s.is_open ? ' - ditutup' : ''}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div>
          <div className="field-label" style={{ marginBottom: 8 }}>
            Produk
          </div>
          {items.map((it, index) => {
            const p = productMap.get(Number(it.product_id));
            const price = storedPrice.get(Number(it.product_id)) ?? p?.price;
            return (
              <div className="item-row" key={index}>
                <Field label={index === 0 ? 'Pilih produk' : ' '}>
                  <select className="select" aria-label={`Produk ${index + 1}`} value={it.product_id} onChange={(e) => setItem(index, { product_id: e.target.value })}>
                    <option value="">Pilih produk</option>
                    {products.map((pr) => (
                      <option key={pr.id} value={pr.id}>
                        {pr.name} ({rupiah(pr.price)})
                      </option>
                    ))}
                    {order?.items
                      .filter((i) => !productMap.has(i.product_id))
                      .map((i) => (
                        <option key={i.product_id} value={i.product_id}>
                          {i.product_name} (tidak dijual lagi)
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label={index === 0 ? 'Jumlah' : ' '}>
                  <input
                    className="input num"
                    aria-label={`Jumlah produk ${index + 1}`}
                    type="number"
                    min="1"
                    step="1"
                    inputMode="numeric"
                    value={it.quantity}
                    onChange={(e) => setItem(index, { quantity: e.target.value })}
                  />
                </Field>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ color: 'var(--danger)' }}
                  aria-label={`Hapus baris produk ${index + 1}`}
                  disabled={items.length === 1}
                  onClick={() => setItems((list) => list.filter((_, i) => i !== index))}
                >
                  <Trash2 size={18} />
                </button>
                {price !== undefined && Number(it.quantity) > 0 && (
                  <div className="sub small muted num">
                    {rupiah(price)} x {Number(it.quantity)} = <strong>{rupiah(price * Number(it.quantity))}</strong>
                  </div>
                )}
              </div>
            );
          })}
          <button type="button" className="btn btn-sm" onClick={() => setItems((list) => [...list, { product_id: '', quantity: 1 }])}>
            <Plus size={14} /> Tambah produk
          </button>
        </div>

        <div className="form-grid">
          <Field label="Catatan" className="span-2" hint="Misalnya permintaan khusus. Jangan tulis data pribadi pelanggan.">
            <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </Field>
          {!isEdit && (
            <Field label="Status awal" className="span-2" hint="Pilih Terkonfirmasi bila pembayaran atau kesepakatan jumlah sudah beres.">
              <select className="select" value={startStatus} onChange={(e) => setStartStatus(e.target.value)}>
                <option value="menunggu">Menunggu konfirmasi</option>
                <option value="terkonfirmasi">Terkonfirmasi</option>
              </select>
            </Field>
          )}
        </div>

        <div>
          {schedule && (
            <p className={`small ${overCapacity ? '' : 'muted'}`} style={overCapacity ? { color: 'var(--danger)', fontWeight: 700 } : undefined}>
              Pesanan ini memakai {units} unit kapasitas. Sisa jadwal {formatDate(schedule.delivery_date)}: {remaining} unit.
              {overCapacity && ' Jumlah melebihi sisa kapasitas.'}
            </p>
          )}
          <div className="total-row">
            <span>Nilai pesanan</span>
            <span className="amount num">{rupiah(total)}</span>
          </div>
        </div>
      </form>
    </Modal>
  );
}
