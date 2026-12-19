import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Info } from 'lucide-react';
import { get } from '../api.js';
import { useFetch } from '../hooks.js';
import { EmptyState, ErrorBox, Field, Loading, PageHeader, StatusBadge } from '../ui.jsx';
import { addDays, formatDate, formatDay, monthBounds, rupiah, todayLocal } from '../format.js';

function presets(today) {
  const thisMonth = monthBounds(today);
  const lastMonth = monthBounds(addDays(thisMonth.from, -1));
  const nextMonth = monthBounds(addDays(thisMonth.to, 1));
  return [
    { key: 'bulan-ini', label: 'Bulan ini', ...thisMonth },
    { key: 'bulan-lalu', label: 'Bulan lalu', ...lastMonth },
    { key: 'bulan-depan', label: 'Bulan depan', ...nextMonth },
  ];
}

export default function RevenuePage() {
  const today = todayLocal();
  const options = useMemo(() => presets(today), [today]);
  const [key, setKey] = useState('bulan-ini');
  const [custom, setCustom] = useState({ from: options[0].from, to: options[0].to });

  const range = key === 'kustom' ? custom : options.find((o) => o.key === key);
  const validRange = range.from && range.to && range.from <= range.to;
  const { data, error, loading, reload } = useFetch(() => (validRange ? get('/api/revenue', { from: range.from, to: range.to }) : Promise.resolve(null)), [range.from, range.to]);

  const maxDate = Math.max(1, ...(data?.by_date ?? []).map((d) => d.value));
  const maxProduct = Math.max(1, ...(data?.by_product ?? []).map((d) => d.value));

  return (
    <>
      <PageHeader title="Estimasi omzet" subtitle="Dihitung dari pesanan terkonfirmasi pada rentang tanggal kirim yang dipilih." />

      <div className="filters">
        <div className="field">
          <span className="field-label">Periode (tanggal kirim)</span>
          <div className="chips">
            {options.map((o) => (
              <button key={o.key} type="button" className="chip" aria-pressed={key === o.key} onClick={() => setKey(o.key)}>
                {o.label}
              </button>
            ))}
            <button type="button" className="chip" aria-pressed={key === 'kustom'} onClick={() => setKey('kustom')}>
              Atur sendiri
            </button>
          </div>
        </div>
        {key === 'kustom' && (
          <>
            <Field label="Dari">
              <input className="input" type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
            </Field>
            <Field label="Sampai">
              <input className="input" type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
            </Field>
          </>
        )}
      </div>
      {!validRange && <p className="muted">Isi tanggal awal dan akhir, dengan tanggal awal tidak melewati tanggal akhir.</p>}

      <ErrorBox error={error} onRetry={reload} />
      {validRange && !data && loading && <Loading />}

      {data && (
        <div className="stack">
          <section className="card tint-sky" style={{ background: 'var(--mist)' }}>
            <div className="muted small" style={{ fontWeight: 700 }}>
              {formatDate(data.period.from)} sampai {formatDate(data.period.to)}
            </div>
            <div className="hero-number num">{rupiah(data.estimated_revenue)}</div>
            <div className="row" style={{ margin: '8px 0 14px', gap: 22 }}>
              <span>
                <strong className="num">{data.order_count}</strong> pesanan dihitung
              </span>
              <span>
                Rata-rata <strong className="num">{rupiah(data.average_order_value)}</strong> per pesanan
              </span>
            </div>
            <div className="caveat">
              <Info size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />
              {data.definition}
            </div>
          </section>

          <section className="card flat">
            <h2 style={{ fontSize: 18, marginBottom: 10 }}>Tidak ikut dihitung</h2>
            <div className="excluded">
              <div>
                <StatusBadge status="menunggu" />
                <div style={{ marginTop: 6 }}>
                  <strong className="num">{data.excluded.menunggu.count}</strong> pesanan, senilai <strong className="num">{rupiah(data.excluded.menunggu.value)}</strong>
                </div>
                <div className="small muted">Masuk setelah dikonfirmasi.</div>
              </div>
              <div>
                <StatusBadge status="dibatalkan" />
                <div style={{ marginTop: 6 }}>
                  <strong className="num">{data.excluded.dibatalkan.count}</strong> pesanan, senilai <strong className="num">{rupiah(data.excluded.dibatalkan.value)}</strong>
                </div>
                <div className="small muted">Tidak pernah dihitung.</div>
              </div>
            </div>
          </section>

          {data.order_count === 0 ? (
            <div className="card">
              <EmptyState title="Belum ada pesanan terkonfirmasi" text="Coba periode lain, atau konfirmasi pesanan yang masih menunggu." action={<Link className="btn btn-primary" to="/pesanan?status=menunggu">Lihat pesanan menunggu</Link>} />
            </div>
          ) : (
            <div className="grid grid-2">
              <section className="card">
                <h2 style={{ marginBottom: 8 }}>Per tanggal kirim</h2>
                {data.by_date.map((d) => (
                  <div className="hbar" key={d.date}>
                    <span className="small nowrap">{formatDay(d.date)}</span>
                    <div className="track" aria-hidden="true">
                      <div className="fill" style={{ width: `${(d.value / maxDate) * 100}%` }} />
                    </div>
                    <span className="num right">
                      <strong>{rupiah(d.value)}</strong>
                      <div className="small muted">{d.orders} pesanan</div>
                    </span>
                  </div>
                ))}
              </section>
              <section className="card">
                <h2 style={{ marginBottom: 8 }}>Per produk</h2>
                {data.by_product.map((p) => (
                  <div className="hbar brown" key={p.product_name} style={{ gridTemplateColumns: 'minmax(90px, 150px) minmax(0, 1fr) 110px' }}>
                    <span className="small">{p.product_name}</span>
                    <div className="track" aria-hidden="true">
                      <div className="fill" style={{ width: `${(p.value / maxProduct) * 100}%` }} />
                    </div>
                    <span className="num right">
                      <strong>{rupiah(p.value)}</strong>
                      <div className="small muted">{p.quantity} terjual</div>
                    </span>
                  </div>
                ))}
              </section>
            </div>
          )}

          {data.orders.length > 0 && (
            <div className="table-wrap">
              <table className="table rtable">
                <thead>
                  <tr>
                    <th>Kode</th>
                    <th>Pemesan</th>
                    <th>Tanggal kirim</th>
                    <th>Status</th>
                    <th className="right">Nilai</th>
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map((o) => (
                    <tr key={o.id}>
                      <td data-label="Kode" className="code">
                        {o.code}
                      </td>
                      <td data-label="Pemesan">{o.customer_label}</td>
                      <td data-label="Tanggal kirim" className="nowrap">
                        {formatDate(o.delivery_date)}
                      </td>
                      <td data-label="Status">
                        <StatusBadge status={o.status} />
                      </td>
                      <td data-label="Nilai" className="right num">
                        <strong>{rupiah(o.total_amount)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td data-label="" colSpan={4}>
                      Total estimasi omzet
                    </td>
                    <td data-label="" className="right num">
                      {rupiah(data.estimated_revenue)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
}
