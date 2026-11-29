import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ClipboardList, House, Layers, LayoutDashboard, LogOut, Menu, Newspaper, Palette, ShieldCheck, UserRound, UsersRound, X } from 'lucide-react';
import { useApp, useCart } from '../shared';
import { NotificationBell } from '../NotificationBell';
import { HeaderCart } from '../HeaderCart';
import { ManagementContext } from './presentation';
import './management.css';

export const managementTabs = role => role === 'buyer' ? [
  ['quotes', 'Yêu cầu đặt tranh', ClipboardList], ['account', 'Hồ sơ tài khoản', UserRound],
] : role === 'admin' ? [
  ['overview', 'Tổng quan', LayoutDashboard], ['quotes', 'Đơn hàng', ClipboardList], ['artworks', 'Quản lý tranh', Palette],
  ['artisans', 'Nghệ nhân & xưởng', UsersRound], ['users', 'Tài khoản', ShieldCheck], ['news', 'Tin tức', Newspaper], ['account', 'Hồ sơ cá nhân', UserRound],
] : [
  ['overview', 'Tổng quan', LayoutDashboard], ['quotes', 'Yêu cầu báo giá', ClipboardList], ['studio', 'Hồ sơ xưởng', House],
  ['products', 'Tranh của xưởng', Palette], ['batches', 'Lô tranh & nhật ký', Layers], ['account', 'Hồ sơ cá nhân', UserRound],
];

export const managementDefaultTab = role => role === 'buyer' ? 'quotes' : 'overview';

export function ManagementShell({ children }) {
  const { user, logout } = useApp();
  const { isMiniCartOpen, closeMiniCart } = useCart();
  const location = useLocation();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const tabs = managementTabs(user.role);
  const defaultTab = managementDefaultTab(user.role);
  const requested = new URLSearchParams(location.search).get('tab') || defaultTab;
  const active = location.pathname.startsWith('/quotes/') ? 'quotes' : tabs.some(([key]) => key === requested) ? requested : defaultTab;
  const title = location.pathname.startsWith('/quotes/') ? 'Chi tiết đơn hàng' : tabs.find(([key]) => key === active)[1];
  const roleLabel = { admin: 'Ban quản lý', artisan: 'Nghệ nhân', buyer: 'Khách hàng' }[user.role];
  const identity = { admin: 'BAN QUẢN LÝ', artisan: 'KHÔNG GIAN XƯỞNG', buyer: 'KHÔNG GIAN CÁ NHÂN' }[user.role];
  useEffect(() => { setMenu(false); }, [location.pathname, location.search]);

  return <ManagementContext.Provider value>
    <div className={'management-shell management-surface' + (user.role === 'buyer' ? ' management-shell--buyer' : '')}>
      <aside className={'management-sidebar' + (menu ? ' is-open' : '')}>
        <Link to="/workspace" className="brand management-brand" aria-label={user.role === 'buyer' ? 'vCraft · Yêu cầu đặt tranh' : 'vCraft · Tổng quan'}>
          <span className="brand-stamp">東<br />湖</span><span>vCraft<small>ĐÔNG HỒ</small></span>
        </Link>
        <div className="management-identity"><span>{identity}</span><strong>{user.name}</strong></div>
        <nav id="management-navigation" aria-label={user.role === 'buyer' ? 'Không gian cá nhân' : 'Quản trị'}>
          {tabs.map(([key, label, Icon]) => <Link key={key} to={'/workspace?tab=' + key}
            aria-current={active === key ? 'page' : undefined} className={active === key ? 'is-active' : ''}>
            <Icon size={19} strokeWidth={1.9} aria-hidden="true" /><span>{label}</span>
          </Link>)}
        </nav>
        <div className="management-website-group">
          <Link to="/" className="management-website-button"><ArrowLeft size={20} strokeWidth={2.2} aria-hidden="true" /><span>Về website</span></Link>
        </div>
        <div className="management-sidebar-end"><span>vCraft · {roleLabel}</span></div>
      </aside>
      <div className="management-main">
        <header className="management-topbar">
          <div className="management-topbar-title"><button type="button" className="management-menu" aria-label={menu ? 'Đóng danh mục' : 'Mở danh mục'} aria-expanded={menu} aria-controls="management-navigation" onClick={() => setMenu(value => !value)}>{menu ? <X size={19} /> : <Menu size={19} />}<span>Danh mục</span></button><span>{title}</span></div>
          <div className="management-topbar-actions">
            <ManagementContext.Provider value={false}>
              {user.role === 'buyer' && <HeaderCart />}
              <NotificationBell key={user.id} user={user} onOpen={closeMiniCart} closeSignal={isMiniCartOpen} />
            </ManagementContext.Provider>
            <div className="nav-user-chip">
              <Link className="user-profile-badge" to="/workspace?tab=account" title={user.role === 'buyer' ? 'Hồ sơ tài khoản' : 'Hồ sơ cá nhân'}>
                <span className="user-avatar">{user.name?.charAt(0).toUpperCase()}</span>
                <div className="user-details">
                  <span className="user-name">{user.name.split(' ').slice(-2).join(' ')}</span>
                  <span className="user-role-tag">{user.role === 'admin' ? 'BQL' : roleLabel}</span>
                </div>
              </Link>
              <button type="button" className="icon-btn logout-btn" title="Đăng xuất" aria-label="Đăng xuất" onClick={() => { logout(); navigate('/'); }}><LogOut size={16} /></button>
            </div>
          </div>
        </header>
        <main className="management-content" id="management-content">{children}</main>
      </div>
    </div>
  </ManagementContext.Provider>;
}
