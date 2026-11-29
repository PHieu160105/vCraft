import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ShoppingCart } from 'lucide-react';
import { useApp, useCart } from './shared';

// Shared by the public header and the Buyer's personal workspace.
export function HeaderCart() {
  const { user } = useApp();
  const { cart, cartCount, isMiniCartOpen, toggleMiniCart, closeMiniCart, openCart } = useCart();
  const cartShellRef = useRef(null);
  const location = useLocation();
  useEffect(() => { closeMiniCart(); }, [location.pathname, location.search]);
  useEffect(() => {
    const outside = event => {
      if (cartShellRef.current && !cartShellRef.current.contains(event.target)) closeMiniCart();
    };
    const keyboard = event => {
      if (event.key === 'Escape' && isMiniCartOpen) {
        closeMiniCart();
        cartShellRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', keyboard);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', keyboard);
    };
  }, [closeMiniCart, isMiniCartOpen]);
  return (
            <div className="nav-cart-shell" ref={cartShellRef}>
              <button
                type="button"
                className="nav-cart-btn"
                title="Giỏ hàng tác phẩm"
                aria-label="Giỏ hàng tác phẩm"
                onClick={toggleMiniCart}
                aria-expanded={isMiniCartOpen}
              >
                <ShoppingCart size={20} />
                {cartCount > 0 && (
                  <span className="nav-cart-badge">{cartCount}</span>
                )}
              </button>

              {isMiniCartOpen && (
                <div
                  className="mini-cart-dropdown"
                  role="dialog"
                  aria-label="Xem nhanh giỏ hàng"
                >
                  <div className="mini-cart-header">
                    <h4>Giỏ tác phẩm</h4>
                    <span className="mini-cart-count">
                      {cart?.items?.length || 0} tác phẩm
                    </span>
                  </div>

                  {!user ? (
                    <div className="mini-cart-empty">
                      <p>Vui lòng đăng nhập để xem và quản lý giỏ hàng</p>
                      <Link
                        to="/dang-nhap"
                        className="btn small full"
                        onClick={closeMiniCart}
                      >
                        Đăng nhập ngay
                      </Link>
                    </div>
                  ) : !cart?.items?.length ? (
                    <div className="mini-cart-empty">
                      <div className="mini-cart-empty-icon">
                        <ShoppingCart size={26} strokeWidth={1.3} />
                      </div>
                      <p>Chưa có tác phẩm nào trong giỏ</p>
                      <Link
                        to="/tranh"
                        className="btn outline small full"
                        onClick={closeMiniCart}
                      >
                        Khám phá bộ sưu tập
                      </Link>
                    </div>
                  ) : (
                    <>
                      <div className="mini-cart-list">
                        {cart.items.slice(0, 3).map((item) => (
                          <Link
                            key={item.productId}
                            to={'/tranh/' + item.productId}
                            onClick={closeMiniCart}
                            className="mini-cart-item mini-cart-item-link"
                            title="Xem chi tiết tác phẩm"
                          >
                            <img
                              src={item.image || '/art/in-tranh.jpg'}
                              alt={item.artworkName}
                            />
                            <div className="mini-cart-info">
                              <h5>{item.artworkName}</h5>
                              <div className="mini-cart-meta">
                                <span>{item.quantity} bản</span>
                                {item.type === 'custom' ? (
                                  <span className="mini-custom-tag">
                                    Độc bản
                                  </span>
                                ) : (
                                  <span>{item.category}</span>
                                )}
                              </div>
                            </div>
                          </Link>
                        ))}
                        {cart.items.length > 3 && (
                          <div className="mini-cart-more">
                            và {cart.items.length - 3} tác phẩm khác…
                          </div>
                        )}
                      </div>

                      <div className="mini-cart-footer">
                        <div className="mini-cart-summary">
                          <span>Tổng cộng</span>
                          <strong>
                            {cart.totalItems} tác phẩm · {cart.totalQuantity} bản in
                          </strong>
                        </div>
                        <button
                          type="button"
                          className="btn full mini-cart-action-btn"
                          onClick={() => {
                            closeMiniCart();
                            openCart();
                          }}
                        >
                          Xem giỏ hàng & Đặt lô
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
  );
}
