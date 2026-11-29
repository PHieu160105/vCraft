import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp, useLoad } from '../shared';

const number = value => Number(value).toLocaleString('vi-VN');
const day = value => value ? value.slice(8, 10) + '/' + value.slice(5, 7) : '—';
const tabUrl = tab => tab === 'artworks' ? '/workspace?tab=artworks&artworkType=custom&approval=pending' : '/workspace?tab=' + tab;
const status = { sent: 'Chờ chào giá', bidding: 'Đang chào giá', accepted: 'Chờ sản xuất', in_production: 'Đang sản xuất', ready: 'Chờ khách nhận', delivered: 'Đã giao' };

export function Overview() {
  const { user } = useApp();
  const [days, setDays] = useState(30);
  const state = useLoad('/dashboard/overview?days=' + days);
  const data = state.data;
  const artisan = user.role === 'artisan';
  return <section className="management-overview" aria-busy={state.loading}>
    <div className="management-page-heading"><div><span className="management-kicker">{artisan ? 'Xưởng của bạn' : 'Làng tranh Đông Hồ'}</span><h1>Tổng quan</h1></div>
      <button type="button" className="btn outline small" disabled={state.loading} onClick={state.reload}>{state.loading ? 'Đang tải…' : 'Làm mới'}</button></div>
    {state.error ? <div className="management-error" role="alert"><p>{state.error}</p><button className="btn outline small" onClick={state.reload}>Thử lại</button></div>
      : state.loading && !data ? <div className="management-loading" role="status">Đang tải tổng quan…</div>
      : data && <>
        <div className="management-metrics">{data.metrics.map(metric => <Link key={metric.key} className="management-metric" to={tabUrl(metric.tab)}>
          <span>{metric.label}</span><strong>{number(metric.value)}</strong><span className="management-metric-rule" />
        </Link>)}</div>
        <div className="management-chart-grid">
          <section className="management-panel management-trend"><div className="management-panel-heading"><h2>Nhịp độ công việc</h2>
            <div className="management-period" role="group" aria-label="Khoảng thời gian biểu đồ">{[7, 30, 90].map(value => <button type="button" key={value} disabled={state.loading} aria-pressed={days === value} onClick={() => setDays(value)}>{value} ngày</button>)}</div></div>
            <TrendChart data={data.trend} artisan={artisan} />
          </section>
          <section className="management-panel"><div className="management-panel-heading"><h2>{artisan ? 'Công việc của xưởng' : 'Tình hình đơn hàng'}</h2><span>Hiện tại</span></div>
            <StatusChart data={data.statusBreakdown} />
          </section>
        </div>
        <div className="management-lower-grid">
          <section className="management-panel"><div className="management-panel-heading"><h2>Cần xử lý</h2><Link to="/workspace?tab=quotes">Xem đơn hàng</Link></div>
            {data.pending.map(item => <Link className="management-review-row" to={tabUrl(item.tab)} key={item.tab}><span>{item.label}</span><strong>{number(item.count)}</strong></Link>)}
            {data.attention.map(order => <Link to={'/quotes/' + order.id} className="management-attention-row" key={order.id}>
              <div><strong>{order.title}</strong><span>Hạn {day(order.deadline)} · {number(order.quantity)} bản</span></div>
              <span className={'management-task-label' + (order.priority === 0 ? ' is-overdue' : '')}>{order.reason}</span>
            </Link>)}
            {!data.attention.length && <p className="management-empty">Không có đơn cần xử lý ngay.</p>}
          </section>
          <section className="management-panel"><div className="management-panel-heading"><h2>{artisan ? 'Đơn của xưởng' : 'Đơn cập nhật gần đây'}</h2><Link to="/workspace?tab=quotes">Tất cả đơn</Link></div>
            <div className="management-orders-table"><table><thead><tr><th>Đơn hàng</th><th>Trạng thái</th><th className="management-number">Bản in</th></tr></thead>
              <tbody>{data.recentOrders.map(order => <tr key={order.id}><td><Link to={'/quotes/' + order.id}>{order.title}</Link><small>Hạn {day(order.deadline)}</small></td><td><span className={'badge status-' + order.status}>{!artisan && order.status === 'sent' ? 'Đã gửi' : status[order.status]}</span></td><td className="management-number">{number(order.quantity)}</td></tr>)}</tbody></table></div>
            {!data.recentOrders.length && <p className="management-empty">{artisan ? 'Xưởng chưa có đơn đảm nhận.' : 'Chưa có đơn hàng.'}</p>}
          </section>
        </div>
        <p className="management-updated">Cập nhật lúc {new Intl.DateTimeFormat('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: data.period.timezone }).format(new Date(data.generatedAt))}</p>
      </>}
  </section>;
}

function TrendChart({ data, artisan }) {
  const id = useId();
  const canvas = useRef(null);
  const [width, setWidth] = useState(632);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    observer.observe(canvas.current);
    return () => observer.disconnect();
  }, []);
  const names = [artisan ? 'Yêu cầu gửi tới xưởng' : 'Yêu cầu đã gửi', artisan ? 'Lô hoàn thành' : 'Đơn đã giao'];
  const totals = [data.reduce((sum, item) => sum + item.received, 0), data.reduce((sum, item) => sum + item.completed, 0)];
  const max = Math.max(4, ...data.flatMap(item => [item.received, item.completed]));
  const top = Math.ceil(max / 4) * 4;
  const x = i => 42 + i * (width - 66) / Math.max(1, data.length - 1);
  const y = value => 190 - value / top * 152;
  const points = key => data.map((item, i) => `${x(i)},${y(item[key])}`).join(' ');
  return <>
    <div className="management-chart-legend">{names.map((name, i) => <span key={name}><i className={i === 0 ? 'series-received' : 'series-completed'} />{name}<strong>{number(totals[i])}</strong></span>)}</div>
    <svg ref={canvas} className="management-trend-chart" viewBox={`0 0 ${width} 224`} role="img" aria-labelledby={id + '-title ' + id + '-description'}>
      <title id={id + '-title'}>{names.join(' và ')}</title><desc id={id + '-description'}>Từ {day(data[0].date)} đến {day(data[data.length - 1].date)}. {names[0]}: {totals[0]}. {names[1]}: {totals[1]}. Bảng số liệu ở bên dưới.</desc>
      {[0, 1, 2, 3, 4].map(i => <g key={i}><line x1="42" x2={width - 24} y1={y(top * i / 4)} y2={y(top * i / 4)} className="management-gridline" /><text x="30" y={y(top * i / 4) + 4} textAnchor="end">{top * i / 4}</text></g>)}
      <polyline points={points('received')} className="management-line series-received" /><polyline points={points('completed')} className="management-line series-completed" />
      {data.filter((_, i) => i === 0 || i === data.length - 1 || i % Math.ceil(data.length / (width < 400 ? 2 : 4)) === 0).map(item => <text key={item.date} x={x(data.indexOf(item))} y="215" textAnchor="middle">{day(item.date)}</text>)}
    </svg>
    {!totals.some(Boolean) && <p className="management-chart-empty">Chưa có hoạt động trong khoảng này.</p>}
    <details className="management-chart-data" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}><summary>Bảng số liệu</summary>
      {expanded && <div className="management-data-scroll"><table><caption className="management-sr-only">Số liệu theo ngày</caption><thead><tr><th>Ngày</th>{names.map(name => <th key={name}>{name}</th>)}</tr></thead><tbody>{data.map(item => <tr key={item.date}><th scope="row">{day(item.date)}</th><td>{item.received}</td><td>{item.completed}</td></tr>)}</tbody></table></div>}
    </details>
  </>;
}

function StatusChart({ data }) {
  const max = Math.max(1, ...data.map(item => item.value));
  return <ul className="management-status-chart" aria-label="Số đơn theo trạng thái">{data.map(item => <li key={item.key}>
    <div><span>{item.label}</span><strong>{number(item.value)}</strong></div>
    <div className="management-bar-track" aria-hidden="true"><span className={'management-bar status-' + item.key} style={{ width: `${item.value / max * 100}%` }} /></div>
  </li>)}</ul>;
}
