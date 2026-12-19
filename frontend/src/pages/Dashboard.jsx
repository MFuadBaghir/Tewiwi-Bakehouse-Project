import { Link } from 'react-router-dom';
import { AlertTriangle, ChefHat, ClipboardList, Hourglass, PackageX, Sparkles, Wallet } from 'lucide-react';
import { get } from '../api.js';
import { useFetch } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { CapacityBar, DateBox, EmptyState, ErrorBox, Loading, PageHeader, StatusBadge } from '../ui.jsx';
import { formatDateLong, formatDay, num, rupiah, PREP_LABEL } from '../format.js';

const STATUS_ORDER = ['menunggu', 'terkonfirmasi', 'diproduksi', 'dikirim', 'selesai', 'dibatalkan'];

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useFetch(() => get('/api/dashboard'), []);

  if (!data) {
    return (
      <>
        <PageHeader title="Ringkasan" />
        {error ? <ErrorBox error={error} onRetry={reload} /> : <Loading />}
      </>
    );
  }

  const { month_revenue: rev } = data;
  const firstName = user?.name?.split(' ')[0] ?? '';

  return (
    <>
      <PageHeader title={`Halo, ${firstName}`} subtitle={`Ringkasan per ${formatDateLong(data.today)}.`} />
      {error && <ErrorBox error={error} onRetry={reload} />}

      {data.prep_alerts.map((s) => (
        <div className="prep-banner" key={s.id}>
          <ChefHat size={28} aria-hidden="true" />
          <div className="txt">
            <strong>
              {s.prep_status === 'hari_ini' ? 'Mulai siapkan hari ini' : 'Masa persiapan'}: pengiriman {formatDay(s.delivery_date)}
            </strong>
            <div>
              {s.order_count} pesanan, {s.used} unit terpakai dari {s.capacity}. Persiapan dimulai {formatDay(s.prep_date)} (H-2).
            </div>
          </div>
          <Link className="btn btn-sm" to={`/produksi?date=${s.delivery_date}`}>
            Lihat rekap produksi
          </Link>
        </div>
      ))}

      <div className="grid grid-stats" style={{ marginTop: data.prep_alerts.length ? 22 : 0 }}>
        <div className="card stat">
          <div className="label">
            <ClipboardList size={16} /> Pesanan aktif
          </div>
          <div className="value num">{data.active_orders}</div>
          <div className="hint">Belum selesai dan belum dibatalkan</div>
        </div>
        <div className="card stat tint-toast">
          <div className="label">
            <Hourglass size={16} /> Menunggu konfirmasi
          </div>
          <div className="value num">{data.orders_by_status.menunggu ?? 0}</div>
          <div className="hint">Perlu dicek jumlah atau pembayarannya</div>
        </div>
        <div className="card stat tint-sky">
          <div className="label">
            <Wallet size={16} /> Estimasi omzet bulan ini
          </div>
          <div className="value num">{rupiah(rev.estimated_revenue)}</div>
          <div className="hint">
            {rev.order_count} pesanan terkonfirmasi. <Link to="/omzet">Lihat rincian</Link>
          </div>
        </div>
        <div className="card stat">
          <div className="label">
            <PackageX size={16} /> Bahan hampir habis
          </div>
          <div className="value num">{data.low_stock.length}</div>
          <div className="hint">{data.low_stock.length ? 'Cek daftar di bawah' : 'Semua stok di atas batas minimum'}</div>
        </div>
      </div>

      <div className="grid grid-2">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>Jadwal kirim terdekat</h2>
              <p className="muted small">Dari pesanan yang tidak dibatalkan.</p>
            </div>
            <Link className="btn btn-sm" to="/jadwal">
              Semua jadwal
            </Link>
          </div>
          {data.upcoming_schedules.length === 0 ? (
            <EmptyState title="Belum ada jadwal" text="Tambahkan jadwal kirim agar pesanan bisa dicatat." />
          ) : (
            <ul className="list">
              {data.upcoming_schedules.map((s) => (
                <li key={s.id}>
                  <DateBox iso={s.delivery_date} />
                  <div className="grow">
                    <div className="spread" style={{ marginBottom: 6 }}>
                      <strong>{formatDay(s.delivery_date)}</strong>
                      <span className="muted small">{s.order_count} pesanan</span>
                    </div>
                    <CapacityBar used={s.used} capacity={s.capacity} />
                    <div className="small muted" style={{ marginTop: 4 }}>
                      {s.is_open ? PREP_LABEL[s.prep_status] : 'Ditutup'}
                      {s.prep_status !== 'lewat' && ` (siapkan ${formatDay(s.prep_date)})`}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="stack">
          <section className="card">
            <div className="card-head">
              <h2>Pesanan per status</h2>
              <Link className="btn btn-sm" to="/pesanan">
                Buka pesanan
              </Link>
            </div>
            <ul className="list">
              {STATUS_ORDER.map((st) => (
                <li key={st}>
                  <StatusBadge status={st} />
                  <strong className="num">{data.orders_by_status[st] ?? 0}</strong>
                </li>
              ))}
            </ul>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>Bahan perlu dibeli</h2>
              <Link className="btn btn-sm" to="/stok">
                Buka stok
              </Link>
            </div>
            {data.low_stock.length === 0 ? (
              <p className="muted">Tidak ada bahan di bawah batas minimum.</p>
            ) : (
              <ul className="list">
                {data.low_stock.map((i) => (
                  <li key={i.id}>
                    <div>
                      <strong>{i.name}</strong>
                      <div className="small muted">Batas minimum {num(i.min_stock)} {i.unit}</div>
                    </div>
                    <span className="badge low">
                      <AlertTriangle size={13} /> {num(i.stock)} {i.unit}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <div className="future" style={{ marginTop: 24 }}>
        <Sparkles size={22} aria-hidden="true" />
        <div>
          <strong>Tahap berikutnya:</strong> prediksi permintaan per produk dan ringkasan otomatis akan muncul di halaman ini setelah modelnya siap.
        </div>
      </div>
    </>
  );
}
