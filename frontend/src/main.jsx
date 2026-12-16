import React, { useState, useEffect, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import {
  HashRouter,
  Routes,
  Route,
  Link,
  NavLink,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import {
  Menu,
  X,
  ArrowUpRight,
  LogOut,
  UserRound,
} from 'lucide-react';
import { AppProvider, useApp, CartProvider, useCart, LoadState } from './shared';
import {
  Home,
  Catalog,
  Product,
  Workshops,
  News,
  Login,
  AuthCallback,
  NotFound,
} from './public';
import { NotificationBell } from './NotificationBell';
import { HeaderCart } from './HeaderCart';
import './fonts.css';
import './style.css';
import './motion.css';

const Workshop = lazy(() => import('./WorkshopProfile').then(m => ({ default: m.WorkshopProfile })));
const VillageMap = lazy(() => import('./VillageMap').then(m => ({ default: m.VillageMap })));
const BatchOrder = lazy(() => import('./BatchOrder').then(m => ({ default: m.BatchOrder })));
const Trace = lazy(() => import('./routes/TraceRoute'));
const Dashboard = lazy(() => import('./workspace').then(m => ({ default: m.Dashboard })));
const QuoteDetail = lazy(() => import('./workspace').then(m => ({ default: m.QuoteDetail })));
const ManagementShell = lazy(() => import('./management/ManagementShell').then(m => ({ default: m.ManagementShell })));

const RouteFallback = () => <section className="wrap page"><LoadState loading /></section>;
const ManagementFallback = () => <main className="management-loading" role="status">Đang tải không gian làm việc…</main>;

function Layout() {
  const { user, loading, logout } = useApp();
  const { isMiniCartOpen, closeMiniCart } = useCart();
  const [menu, setMenu] = useState(false);
  const location = useLocation(),
    navigate = useNavigate();
  const isAuthPage =
    location.pathname === '/dang-nhap' || location.pathname === '/dang-ky';

  useEffect(() => {
    setMenu(false);
    closeMiniCart();
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const managementRoute = location.pathname === '/workspace' || /^\/quotes\/[^/]+$/.test(location.pathname);
  if (managementRoute && loading) return <main className="management-loading" role="status">Đang tải tài khoản…</main>;
  if (managementRoute && ['admin', 'artisan', 'buyer'].includes(user?.role)) {
    return <Suspense fallback={<ManagementFallback />}><ManagementShell><Routes>
      <Route path="/workspace" element={<Dashboard />} />
      <Route path="/quotes/:id" element={<QuoteDetail />} />
    </Routes></ManagementShell></Suspense>;
  }

  return (
    <>
      <header>
        <div className="nav-shell">
          <Link to="/" className="brand">
            <span className="brand-stamp">
              東<br />
              湖
            </span>
            <span>
              vCraft<small>ĐÔNG HỒ</small>
            </span>
          </Link>
          <button
            className="mobile-toggle icon-btn"
            aria-label="Mở menu"
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
          <nav className={menu ? 'open' : ''}>
            <NavLink to="/" end>
              Trang chủ
            </NavLink>
            <NavLink to="/tranh">Bộ sưu tập</NavLink>
            <NavLink to="/xuong">Nghệ nhân & xưởng</NavLink>
            <NavLink to="/ban-do">Bản đồ làng nghề</NavLink>
            <NavLink to="/tin-tuc">Chuyện làng</NavLink>
          </nav>
          <div className="nav-actions">
            <HeaderCart />

            {user && ['buyer', 'artisan'].includes(user.role) && <NotificationBell key={user.id} user={user} onOpen={closeMiniCart} closeSignal={isMiniCartOpen} />}
            <div className="nav-user">
              {user ? (
                <div className="nav-user-chip">
                  <Link
                    className="user-profile-badge"
                    to="/workspace"
                    title="Không gian làm việc & Hồ sơ tài khoản"
                  >
                    <span className="user-avatar">
                      {user.name?.charAt(0).toUpperCase()}
                    </span>
                    <div className="user-details">
                      <span className="user-name">
                        {user.name.split(' ').slice(-2).join(' ')}
                      </span>
                      <span className="user-role-tag">
                        {user.role === 'admin'
                          ? 'BQL'
                          : user.role === 'artisan'
                            ? 'Nghệ nhân'
                            : 'Khách hàng'}
                      </span>
                    </div>
                  </Link>
                  <button
                    className="icon-btn logout-btn"
                    title="Đăng xuất"
                    aria-label="Đăng xuất"
                    onClick={() => {
                      logout();
                      navigate('/');
                    }}
                  >
                    <LogOut size={16} />
                  </button>
                </div>
              ) : isAuthPage ? null : (
                <div className="nav-auth-group">
                  <Link className="nav-btn nav-btn-outline" to="/dang-nhap">
                    Đăng nhập
                  </Link>
                  <Link className="nav-btn nav-btn-primary" to="/dang-ky">
                    Đăng ký
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <main key={location.pathname}>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/tranh" element={<Catalog />} />
            <Route path="/tranh/:id" element={<Product />} />
            <Route path="/xuong" element={<Workshops />} />
            <Route path="/xuong/:id" element={<Workshop />} />
            <Route path="/ban-do" element={<VillageMap />} />
            <Route path="/tin-tuc" element={<News />} />
            <Route path="/dang-nhap" element={<Login />} />
            <Route path="/dang-ky" element={<Login initialRegister={true} />} />
            <Route path="/auth/callback" element={<AuthCallback />} />
            <Route path="/workspace" element={<Dashboard />} />
            <Route path="/batch-order" element={<BatchOrder />} />
            <Route path="/quotes/:id" element={<QuoteDetail />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      <footer>
        <div className="footer-main">
          <Link className="brand" to="/">
            <span className="brand-stamp">
              東<br />
              湖
            </span>
            <span>
              vCraft<small>ĐÔNG HỒ</small>
            </span>
          </Link>
          <h2>
            Nét mộc còn mãi.
            <br />
            <em>Câu chuyện còn xa.</em>
          </h2>
          <div>
            <Link to="/tranh">Khám phá bộ sưu tập ↗</Link>
            <Link to="/ban-do">Ghé thăm làng tranh ↗</Link>
            <Link to="/workspace">Kết nối đặt tranh ↗</Link>
          </div>
        </div>
        <div className="footer-bottom">
          <span>© 2026 vCraft · Đồ án triển lãm số Đông Hồ</span>
          <span>Xưởng, giá, chứng nhận và nhật ký mẫu là dữ liệu demo.</span>
        </div>
        <details className="credits">
          <summary>Nguồn hình ảnh & bản quyền</summary>
          <p>
            Tranh: Wikimedia Commons, phạm vi công cộng. Ảnh in tranh:{' '}
            <a
              href="https://commons.wikimedia.org/wiki/File:Kreado_de_pentra%C4%B5o_en_vila%C4%9Do_%C4%90%C3%B4ng_H%E1%BB%93_01.jpg"
              target="_blank"
              rel="noreferrer"
            >
              RG72 / Wikimedia Commons
            </a>{' '}
            ·{' '}
            <a
              href="https://creativecommons.org/licenses/by-sa/4.0/"
              target="_blank"
              rel="noreferrer"
            >
              CC BY-SA 4.0
            </a>
            . Ảnh cắt khung khi hiển thị, minh họa nghề, không đại diện cho danh
            tính xưởng demo. Danh sách nguồn chi tiết trong
            public/art/SOURCES.md.
          </p>
        </details>
      </footer>
    </>
  );
}

function TraceDocument() {
  const { pathname } = useLocation();
  useEffect(() => {
    document.body.classList.add('trace-document-open');
    window.scrollTo(0, 0);
    return () => document.body.classList.remove('trace-document-open');
  }, [pathname]);
  return <main className="trace-document"><Suspense fallback={<main className="management-loading" role="status">Đang mở câu chuyện lô tranh…</main>}><Trace /></Suspense></main>;
}

function AppRoutes() {
  return <Routes>
    <Route path="/trace/:id" element={<TraceDocument />} />
    <Route path="*" element={<AppProvider><CartProvider><Layout /></CartProvider></AppProvider>} />
  </Routes>;
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HashRouter>
      <AppRoutes />
    </HashRouter>
  </React.StrictMode>,
);

import './request-bridge';
