import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { get } from '../api.js';
import { useFetch } from '../hooks.js';
import { Alert, CapacityBar, EmptyState, ErrorBox, Field, Loading, PageHeader, StatusBadge } from '../ui.jsx';
import { PREP_LABEL, formatDateLong, formatDay } from '../format.js';

export default function ProductionPage() {
  const [params, setParams] = useSearchParams();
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
    </>
  );
}
