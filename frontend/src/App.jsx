import { useEffect, useState } from 'react';
import { Navigate, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Banknote, CalendarDays, ChefHat, ClipboardList, Croissant, HandCoins, LayoutDashboard, LogOut, Menu, MessageCircleQuestion, Package, Users } from 'lucide-react';
import { useAuth } from './auth.jsx';
import { EmptyState, Loading, PageHeader } from './ui.jsx';
import LoginPage from './pages/Login.jsx';
import DashboardPage from './pages/Dashboard.jsx';
import OrdersPage from './pages/Orders.jsx';
import SchedulesPage from './pages/Schedules.jsx';
import ProductionPage from './pages/Production.jsx';
import ProductsPage from './pages/Products.jsx';
import StockPage from './pages/Stock.jsx';
import RevenuePage from './pages/Revenue.jsx';
import EmployeesPage from './pages/Employees.jsx';
import PayrollPage from './pages/Payroll.jsx';
import ChatPage from './pages/Chat.jsx';

const NAV = [
  { to: '/', label: 'Ringkasan', icon: LayoutDashboard, end: true },
  { to: '/pesanan', label: 'Pesanan', icon: ClipboardList },
  { to: '/jadwal', label: 'Jadwal kirim', icon: CalendarDays },
  { to: '/produksi', label: 'Rekap produksi', icon: ChefHat },
  { to: '/produk', label: 'Produk', icon: Croissant },
  { to: '/stok', label: 'Stok bahan', icon: Package },
  { to: '/omzet', label: 'Estimasi omzet', icon: Banknote },
  { to: '/tanya', label: 'Tanya Data', icon: MessageCircleQuestion },
  { to: '/karyawan', label: 'Karyawan', icon: Users, ownerOnly: true },
  { to: '/gaji', label: 'Penggajian', icon: HandCoins, ownerOnly: true },
];

function Brand({ sub = true }) {
  return (
    <NavLink to="/" className="brand" aria-label="Tewiwi Bakehouse, ke halaman ringkasan">
      <span className="brand-word">tewiwi</span>
      <span className="brand-pill">bakehouse</span>
      {sub && <span className="brand-sub">Smart Order</span>}
    </NavLink>
  );
}

function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="shell">
      <div className="topbar no-print">
        <NavLink to="/" className="brand" style={{ padding: 0 }} aria-label="Tewiwi Bakehouse">
          <span className="brand-word">tewiwi</span>
        </NavLink>
        <button type="button" className="icon-btn" onClick={() => setOpen((v) => !v)} aria-label="Buka menu" aria-expanded={open}>
          <Menu size={24} />
        </button>
      </div>
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <Brand />
        <nav className="nav" aria-label="Menu utama">
          {NAV.filter((n) => !n.ownerOnly || user?.role === 'owner').map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}>
              <Icon size={20} />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="userbox">
            <div>
              <strong>{user?.name}</strong>
              <span className="role">{user?.role}</span>
            </div>
            <button type="button" className="icon-btn" onClick={logout} aria-label="Keluar">
              <LogOut size={20} />
            </button>
          </div>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}

// Data gaji hanya untuk owner. Server juga menolak akun lain, ini hanya agar tampilannya jelas.
function OwnerOnly({ children }) {
  const { user } = useAuth();
  if (user?.role === 'owner') return children;
  return (
    <>
      <PageHeader title="Khusus owner" />
      <div className="card">
        <EmptyState title="Halaman ini hanya untuk akun owner" text="Data karyawan dan gaji bersifat sensitif. Masuk dengan akun owner untuk membukanya." />
      </div>
    </>
  );
}

function RequireAuth() {
  const { user, checking } = useAuth();
  if (checking) return <Loading text="Memeriksa sesi..." />;
  if (!user) return <Navigate to="/masuk" replace />;
  return <Layout />;
}

export default function App() {
  const { user, checking } = useAuth();
  return (
    <Routes>
      <Route path="/masuk" element={checking ? <Loading /> : user ? <Navigate to="/" replace /> : <LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route index element={<DashboardPage />} />
        <Route path="pesanan" element={<OrdersPage />} />
        <Route path="jadwal" element={<SchedulesPage />} />
        <Route path="produksi" element={<ProductionPage />} />
        <Route path="produk" element={<ProductsPage />} />
        <Route path="stok" element={<StockPage />} />
        <Route path="omzet" element={<RevenuePage />} />
        <Route path="tanya" element={<ChatPage />} />
        <Route path="karyawan" element={<OwnerOnly><EmployeesPage /></OwnerOnly>} />
        <Route path="gaji" element={<OwnerOnly><PayrollPage /></OwnerOnly>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
