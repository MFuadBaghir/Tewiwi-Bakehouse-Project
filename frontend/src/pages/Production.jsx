import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { PackageCheck, Printer } from 'lucide-react';
import { get, post } from '../api.js';
import { useFetch } from '../hooks.js';
import { Alert, CapacityBar, ConfirmDialog, EmptyState, ErrorBox, Field, Loading, PageHeader, StatusBadge, useToast } from '../ui.jsx';
import { COST_REASON_LABEL, PREP_LABEL, formatDateLong, formatDay, num, rupiah } from '../format.js';

export default function ProductionPage() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [confirmUse, setConfirmUse] = useState(false);
  const [using, setUsing] = useState(false);
  const upcoming = useFetch(() => get('/api/schedules', { upcoming: 'true' }), []);
  const date = params.get('date') ?? '';

  // Tanpa tanggal terpilih: pilih jadwal yang paling relevan (sedang masa persiapan, lalu yang terdekat).
  useEffect(() => {
    if (date || !upcoming.data?.length) return;
    const withOrders = upcoming.data.filter((s) => s.order_count > 0);
    const pick = withOrders.find((s) => s.prep_status === 'hari_ini' || s.prep_status === 'berjalan') ?? withOrders[0] ?? upcoming.data[0];
    setParams({ date: pick.delivery_date }, { replace: true });
  }, [date, upcoming.data, setParams]);

  const rec = useFetch(() => (date ? get('/api/production', { date }) : Promise.resolve(null)), [date]);
  const data = rec.data;
  const chips = (upcoming.data ?? []).slice(0, 8);

  async function recordUsage() {
    setUsing(true);
    try {
      const res = await post('/api/production/consume', { date });
      toast.success(`Pemakaian ${res.recorded.length} bahan dicatat ke stok`);
      setConfirmUse(false);
      rec.reload();
    } catch (err) {
      setConfirmUse(false);
      toast.error(err.message);
      rec.reload();
    } finally {
      setUsing(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Rekap produksi"
        subtitle="Jumlah tiap produk yang harus dibuat untuk satu tanggal kirim. Pesanan yang dibatalkan tidak ikut dihitung."
        actions={
          <button type="button" className="btn" onClick={() => window.print()} disabled={!data?.schedule}>
            <Printer size={18} /> Cetak
          </button>
        }
      />

      <div className="filters no-print">
        <Field label="Tanggal kirim">
          <input className="input" type="date" value={date} onChange={(e) => e.target.value && setParams({ date: e.target.value })} />
        </Field>
        <div className="field">
          <span className="field-label">Jadwal terdekat</span>
          <div className="chips">
            {chips.map((s) => (
              <button key={s.id} type="button" className="chip" aria-pressed={s.delivery_date === date} onClick={() => setParams({ date: s.delivery_date })}>
                {formatDay(s.delivery_date)} ({s.order_count})
              </button>
            ))}
          </div>
        </div>
      </div>

      <ErrorBox error={rec.error} onRetry={rec.reload} />
      {!date || (!data && rec.loading) ? (
        <Loading />
      ) : !data?.schedule ? (
        <div className="card">
          <EmptyState
            title="Belum ada jadwal di tanggal ini"
            text="Buat jadwal kirim untuk tanggal tersebut agar pesanan bisa dicatat dan direkap."
            action={
              <Link className="btn btn-primary" to="/jadwal">
                Ke jadwal kirim
              </Link>
            }
          />
        </div>
      ) : (
        <div className="stack">
          <div className="card">
            <div className="card-head">
              <div>
                <h2>{formatDateLong(data.date)}</h2>
                <p className="muted">
                  {data.schedule.label ? `${data.schedule.label}. ` : ''}
                  Persiapan dimulai {formatDay(data.prep_date)} (H-2).
                </p>
              </div>
              <span className={`badge ${data.prep_status === 'hari_ini' || data.prep_status === 'berjalan' ? 'prep' : 'neutral'} plain`}>{PREP_LABEL[data.prep_status]}</span>
            </div>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
              <div>
                <div className="muted small">Total produk</div>
                <div className="hero-number num" style={{ fontSize: 44 }}>
                  {data.total_quantity}
                </div>
              </div>
              <div>
                <div className="muted small">Jumlah pesanan</div>
                <div className="hero-number num" style={{ fontSize: 44 }}>
                  {data.orders.length}
                </div>
              </div>
              <div>
                <div className="muted small" style={{ marginBottom: 6 }}>
                  Kapasitas jadwal
                </div>
                <CapacityBar used={data.schedule.used} capacity={data.schedule.capacity} />
              </div>
            </div>
          </div>

          {data.items.some((i) => i.quantity_unconfirmed > 0) && (
            <Alert kind="warn">
              Sebagian jumlah belum terkonfirmasi. Kolom "Belum konfirmasi" menunjukkan jumlah yang masih berstatus menunggu, jadi angkanya bisa berubah sebelum produksi.
            </Alert>
          )}

          {data.items.length === 0 ? (
            <div className="card">
              <EmptyState title="Belum ada pesanan" text="Belum ada pesanan aktif untuk tanggal ini." />
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table rtable">
                <thead>
                  <tr>
                    <th>Produk</th>
                    <th className="right">Jumlah dibuat</th>
                    <th className="right">Belum konfirmasi</th>
                    <th className="right">Jumlah pesanan</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((i) => (
                    <tr key={i.product_name}>
                      <td data-label="Produk">
                        <strong>{i.product_name}</strong>
                      </td>
                      <td data-label="Jumlah dibuat" className="right num">
                        <strong style={{ fontSize: 18 }}>{i.quantity}</strong>
                      </td>
                      <td data-label="Belum konfirmasi" className="right num">
                        {i.quantity_unconfirmed || '0'}
                      </td>
                      <td data-label="Jumlah pesanan" className="right num">
                        {i.order_count}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td data-label="Total">Total</td>
                    <td data-label="Jumlah dibuat" className="right num">
                      {data.total_quantity}
                    </td>
                    <td data-label="" />
                    <td data-label="" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}


          {data.items.length > 0 && <NeedsSection needs={data.needs} onRecord={() => setConfirmUse(true)} />}

          {data.orders.length > 0 && (
            <section className="card">
              <h2 style={{ marginBottom: 10 }}>Pesanan pada tanggal ini</h2>
              <div className="chips">
                {data.orders.map((o) => (
                  <Link key={o.id} to={`/pesanan?jadwal=${data.schedule.id}`} className="row" style={{ textDecoration: 'none', gap: 8 }}>
                    <span className="code" style={{ fontFamily: 'var(--display)', fontWeight: 600 }}>
                      {o.code}
                    </span>
                    <span className="muted small">{o.customer_label}</span>
                    <StatusBadge status={o.status} />
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
      {confirmUse && data?.needs && (
        <ConfirmDialog
          title="Catat pemakaian bahan ke stok?"
          message={`Stok akan dikurangi: ${data.needs.ingredients
            .filter((i) => i.remaining_need > 0)
            .map((i) => `${i.name} ${num(i.remaining_need)} ${i.unit}`)
            .join(', ')}. Hanya bagian yang belum tercatat yang dikurangi, jadi tombol ini aman ditekan lagi bila ada pesanan tambahan.`}
          confirmLabel="Catat ke stok"
          busy={using}
          onConfirm={recordUsage}
          onClose={() => setConfirmUse(false)}
        />
      )}
    </>
  );
}

function NeedsSection({ needs, onRecord }) {
  const short = needs.ingredients.filter((i) => i.shortage > 0);
  return (
    <section className="stack">
      <div className="card">
        <div className="card-head">
          <div>
            <h2>Kebutuhan bahan</h2>
            <p className="muted small">Dari resep produk dikalikan jumlah pesanan aktif, dibandingkan dengan stok sekarang.</p>
          </div>
          <button type="button" className="btn btn-primary no-print" onClick={onRecord} disabled={!needs.has_pending_usage}>
            <PackageCheck size={18} /> Catat pemakaian ke stok
          </button>
        </div>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <div>
            <div className="muted small">Perkiraan biaya bahan</div>
            <div className="hero-number num" style={{ fontSize: 34 }}>
              {rupiah(needs.material_cost)}
            </div>
            <div className="small muted">Jumlah produk x biaya bahan per produk, dengan harga bahan pada tanggal kirim.</div>
          </div>
          <div>
            <div className="muted small">Pemakaian di stok</div>
            <div style={{ marginTop: 6 }}>
              {needs.ingredients.length === 0 ? (
                <span className="muted">Belum ada resep yang terhitung</span>
              ) : needs.has_pending_usage ? (
                <span className="badge prep plain">Belum dicatat ke stok</span>
              ) : (
                <span className="badge good">Sudah tercatat semua</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {needs.incomplete_products.length > 0 && (
        <Alert kind="warn">
          <strong>Kebutuhan bahan belum lengkap:</strong>{' '}
          {needs.incomplete_products.map((p) => `${p.product_name} (${COST_REASON_LABEL[p.reason].toLowerCase()})`).join(', ')}. Isi di halaman Produk agar kebutuhan bahan dan biaya akurat.
        </Alert>
      )}
      {short.length > 0 && (
        <Alert kind="error">
          <strong>Stok kurang untuk produksi ini:</strong> {short.map((i) => `${i.name} (kurang ${num(i.shortage)} ${i.unit})`).join(', ')}. Belanja dulu dan catat sebagai bahan masuk.
        </Alert>
      )}

      {needs.ingredients.length > 0 && (
        <div className="table-wrap">
          <table className="table rtable">
            <thead>
              <tr>
                <th>Bahan</th>
                <th className="right">Dibutuhkan</th>
                <th className="right">Sudah dicatat</th>
                <th className="right">Stok sekarang</th>
                <th>Kondisi</th>
              </tr>
            </thead>
            <tbody>
              {needs.ingredients.map((i) => (
                <tr key={i.ingredient_id} className={i.shortage > 0 ? 'need-short' : ''}>
                  <td data-label="Bahan">
                    <strong>{i.name}</strong>
                  </td>
                  <td data-label="Dibutuhkan" className="right num nowrap">
                    <strong>{num(i.needed)}</strong> {i.unit}
                  </td>
                  <td data-label="Sudah dicatat" className="right num nowrap">
                    {num(i.recorded)} {i.unit}
                    {i.surplus_recorded > 0 && <div className="small muted">lebih {num(i.surplus_recorded)} dari kebutuhan</div>}
                  </td>
                  <td data-label="Stok sekarang" className="right num nowrap">
                    {num(i.stock)} {i.unit}
                  </td>
                  <td data-label="Kondisi">
                    {i.remaining_need === 0 ? (
                      <span className="badge neutral plain">Tercatat</span>
                    ) : i.shortage > 0 ? (
                      <span className="badge low">Kurang {num(i.shortage)} {i.unit}</span>
                    ) : (
                      <span className="badge good">Cukup</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
