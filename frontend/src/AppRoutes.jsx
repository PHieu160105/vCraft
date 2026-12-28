import React, { useState, useEffect, lazy, Suspense } from 'react';
import {
  Routes,
  Route,
  useLocation,
  useNavigate,
} from 'react-router-dom';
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

import { SiteHeader, SiteFooter } from './SiteChrome';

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
      <SiteHeader
        user={user}
        isAuthPage={isAuthPage}
        menu={menu}
        onToggleMenu={() => setMenu(open => !open)}
        onLogout={() => {
          logout();
          navigate('/');
        }}
        isMiniCartOpen={isMiniCartOpen}
        closeMiniCart={closeMiniCart}
      />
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
      <SiteFooter />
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

export function AppRoutes() {
  return <Routes>
    <Route path="/trace/:id" element={<TraceDocument />} />
    <Route path="*" element={<AppProvider><CartProvider><Layout /></CartProvider></AppProvider>} />
  </Routes>;
}
