import React from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Menu, X, LogOut } from 'lucide-react';
import { HeaderCart } from './HeaderCart';
import { NotificationBell } from './NotificationBell';

function BrandLink() {
  return (
    <Link to="/" className="brand">
      <span className="brand-stamp">
        東<br />
        湖
      </span>
      <span>
        vCraft<small>ĐÔNG HỒ</small>
      </span>
    </Link>
  );
}

export function SiteHeader({ user, isAuthPage, menu, onToggleMenu, onLogout, isMiniCartOpen, closeMiniCart }) {
  return (
    <header>
      <div className="nav-shell">
        <BrandLink />
        <button
          className="mobile-toggle icon-btn"
          aria-label="Mở menu"
          onClick={onToggleMenu}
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
                  onClick={onLogout}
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
  );
}

export function SiteFooter() {
  return (
    <footer>
      <div className="footer-main">
        <BrandLink />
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
  );
}
