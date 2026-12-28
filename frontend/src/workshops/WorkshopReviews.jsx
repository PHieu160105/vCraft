import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import { api, date, LoadState, Pagination, useApp, useLoad } from '../shared';
import './workshop-reviews.css';

const RATINGS = [1, 2, 3, 4, 5];
const formatRating = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export function WorkshopReviews({ workshopId }) {
  const { user, loading: loadingUser } = useApp();
  const [page, setPage] = useState(1);
  const [saved, setSaved] = useState(false);
  const url = '/workshops/' + workshopId + '/reviews';
  const reviews = useLoad(url + '?page=' + page);
  const data = reviews.data;

  function onSaved() {
    setSaved(true);
    if (page === 1) reviews.reload();
    else setPage(1);
  }

  return (
    <section className="sp-shell workshop-reviews" id="sp-reviews" aria-labelledby="sp-reviews-title">
      <div className="sp-section-heading">
        <h2 id="sp-reviews-title">Đánh giá trải nghiệm</h2>
        {data?.total > 0 && (
          <p className="workshop-review-summary">
            <Star size={18} fill="currentColor" aria-hidden="true" />
            <strong>{formatRating.format(data.average)}/5</strong>
            <span>· {data.total} đánh giá</span>
          </p>
        )}
      </div>
      <LoadState {...reviews} retry={reviews.reload} />
      {!reviews.loading && !reviews.error && data && (
        data.total ? <>
          <ul className="workshop-review-list">
            {data.items.map(review => (
              <li key={review._id}>
                <div className="workshop-review-meta">
                  <strong>{review.authorName}</strong>
                  <time dateTime={review.createdAt}>{date(review.createdAt)}</time>
                </div>
                <span className="workshop-review-stars" aria-label={review.rating + ' trên 5 sao'}>
                  {RATINGS.map(value => <Star key={value} size={15} fill={value <= review.rating ? 'currentColor' : 'none'} aria-hidden="true" />)}
                </span>
                <p>{review.comment}</p>
              </li>
            ))}
          </ul>
          <Pagination page={page} pages={data.pages} onPageChange={setPage} />
        </> : <p>Chưa có đánh giá. Bạn đã ghé xưởng? Hãy chia sẻ trải nghiệm của mình.</p>
      )}
      {!loadingUser && !user && <p><Link className="sp-text-link" to="/dang-nhap">Đăng nhập để đánh giá</Link></p>}
      {user?.role === 'buyer' && (
        saved
          ? <p role="status">Cảm ơn bạn đã chia sẻ trải nghiệm.</p>
          : <ReviewForm url={url} onSaved={onSaved} />
      )}
    </section>
  );
}

function ReviewForm({ url, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setError('');
    setBusy(true);
    try {
      await api(url, {
        method: 'POST',
        body: { rating: Number(fields.get('rating')), comment: fields.get('comment') },
      });
      onSaved();
    } catch (error) {
      setError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="workshop-review-form" onSubmit={submit}>
      <h3>Chia sẻ chuyến ghé xưởng</h3>
      <label>
        Mức đánh giá
        <select name="rating" required defaultValue="">
          <option value="" disabled>Chọn số sao</option>
          {[...RATINGS].reverse().map(value => <option key={value} value={value}>{value} sao</option>)}
        </select>
      </label>
      <label>
        Trải nghiệm của bạn
        <textarea name="comment" rows={4} required maxLength={1000} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="btn" disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi đánh giá'}</button>
    </form>
  );
}
