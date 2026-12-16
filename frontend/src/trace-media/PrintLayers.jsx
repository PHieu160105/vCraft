import { useEffect, useId, useRef, useState } from 'react';
import { Check, GripHorizontal, ImageOff, Layers3, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import { findArtworkFilm } from './artwork-films.mjs';
import { PRINT_INKS, inkPassOpacity, separatePrintPixels } from './print-separation.mjs';
import './print-layers.css';

async function prepareInkLayers(sources, signal) {
  let response;
  for (const src of sources) {
    const candidate = await fetch(src, { signal });
    if (candidate.ok) { response = candidate; break; }
  }
  if (!response) throw new Error('Image unavailable');
  const blob = await response.blob();
  let bitmap, objectUrl;
  try {
    bitmap = await createImageBitmap(blob);
  } catch (error) {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    // Some browsers cannot decode SVG blobs with createImageBitmap. Decode the
    // same-origin image element instead, then draw it into the sampling canvas.
    objectUrl = URL.createObjectURL(blob);
    const image = new Image();
    image.decoding = 'async';
    image.src = objectUrl;
    await image.decode();
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    bitmap = image;
  }
  try {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
    const scale = Math.min(1, 960 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale));
    const sample = document.createElement('canvas'); sample.width = width; sample.height = height;
    const context = sample.getContext('2d', { willReadFrequently: true });
    context.drawImage(bitmap, 0, 0, width, height);
    const { data } = context.getImageData(0, 0, width, height);
    const separation = separatePrintPixels(data, width, height);
    const buffers = PRINT_INKS.map(() => new Uint8ClampedArray(data.length));
    for (let pixel = 0, i = 0; pixel < separation.assignment.length; pixel++, i += 4) {
      const target = buffers[separation.assignment[pixel]];
      target[i] = data[i]; target[i + 1] = data[i + 1]; target[i + 2] = data[i + 2]; target[i + 3] = data[i + 3];
    }
    const layers = separation.stages.map(stage => {
      const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
      canvas.getContext('2d').putImageData(new ImageData(buffers[stage.layer], width, height), 0, 0);
      return canvas;
    });
    const fit = Math.min(852 / width, 608 / height);
    const texture = document.createElement('canvas'); texture.width = 128; texture.height = 128;
    const fibre = texture.getContext('2d');
    for (let i = 0; i < 85; i++) {
      const x = i * 73.71 % 128, y = i * 47.33 % 128;
      fibre.strokeStyle = i % 3 ? '#947d4c14' : '#fff9e72e'; fibre.lineWidth = i % 3 ? .4 : .8;
      fibre.beginPath(); fibre.moveTo(x, y); fibre.lineTo(x + 2 + i % 7, y + (i % 2 ? .6 : -.7)); fibre.stroke();
    }
    return { ...separation, layers, texture, original: sample, rect: { x: (960 - width * fit) / 2, y: (720 - height * fit) / 2, width: width * fit, height: height * fit } };
  } finally {
    bitmap.close?.();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export function PrintLayers({ product, motion }) {
  const root = useRef(null), canvas = useRef(null), prepared = useRef(null), playFrame = useRef(null);
  const [seen, setSeen] = useState(false), [visible, setVisible] = useState(false), [tabVisible, setTabVisible] = useState(!document.hidden);
  const [model, setModel] = useState(null), [error, setError] = useState(''), [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState(0), [playing, setPlaying] = useState(false);
  const progressRef = useRef(0), rangeId = useId(), titleId = useId(), hintId = useId();
  const film = findArtworkFilm(product);
  const sources = [...new Set([film?.artworkImage, product.images?.[0]].filter(Boolean))];
  const src = sources[0], sourcesKey = sources.join('\0'), name = product.name || 'bức tranh';
  const stages = model?.stages || PRINT_INKS.map((ink, layer) => ({ ...ink, layer }));
  const ready = !!model, canAnimate = ready && stages.length > 1 && motion;
  const active = Math.min(stages.length - 1, Math.ceil(progress / 100 * (stages.length - 1)));
  const current = stages[active];
  progressRef.current = progress;
  const stop = () => { cancelAnimationFrame(playFrame.current); setPlaying(false); };
  const change = value => setProgress(value);

  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting && entry.intersectionRatio >= .1);
      if (entry.isIntersecting) setSeen(true);
    }, { threshold: [0, .1], rootMargin: '80px 0px' });
    observer.observe(root.current);
    const visibility = () => setTabVisible(!document.hidden);
    document.addEventListener('visibilitychange', visibility);
    return () => { observer.disconnect(); document.removeEventListener('visibilitychange', visibility); cancelAnimationFrame(playFrame.current); };
  }, []);

  useEffect(() => {
    if (!seen) return;
    const abort = new AbortController(); let disposed = false;
    stop(); setError(''); setModel(null); setProgress(0); prepared.current = null;
    if (!sources.length) { setError('Xưởng đang cập nhật ảnh tranh cho trải nghiệm này.'); return () => abort.abort(); }
    prepareInkLayers(sources, abort.signal).then(result => {
      if (disposed) return;
      prepared.current = result; setModel({ stages: result.stages, paper: result.paper });
    }).catch(failure => {
      if (!disposed && failure.name !== 'AbortError') setError('Chưa chuẩn bị được các lớp màu từ ảnh tranh. Bạn thử tải lại nhé.');
    });
    return () => {
      disposed = true; abort.abort();
      if (prepared.current) for (const layer of [...prepared.current.layers, prepared.current.texture, prepared.current.original]) { layer.width = 0; layer.height = 0; }
      prepared.current = null;
    };
  }, [sourcesKey, seen, attempt]);

  useEffect(() => {
    const context = canvas.current?.getContext('2d'), artwork = prepared.current;
    if (!context) return;
    context.clearRect(0, 0, 960, 720);
    context.fillStyle = artwork ? `rgb(${artwork.paper.join(' ')})` : '#efe4cc';
    context.fillRect(0, 0, 960, 720);
    if (!artwork) return;
    artwork.pattern ||= context.createPattern(artwork.texture, 'repeat');
    context.fillStyle = artwork.pattern; context.fillRect(0, 0, 960, 720);
    const { rect } = artwork;
    if (progress >= 100) {
      context.drawImage(artwork.original, rect.x, rect.y, rect.width, rect.height);
      return;
    }
    artwork.layers.forEach((layer, index) => {
      // Reveal the photograph's paper texture with the last pass. The opening
      // stays genuinely blank instead of showing silhouettes of unprinted areas.
      const opacity = inkPassOpacity(progress, index === 0 ? artwork.layers.length - 1 : index, artwork.layers.length);
      if (!opacity) return;
      context.globalAlpha = opacity; context.drawImage(layer, rect.x, rect.y, rect.width, rect.height);
    });
    context.globalAlpha = 1;
  }, [progress, model]);

  useEffect(() => {
    if (!canAnimate || !visible || !tabVisible) { stop(); return; }
    setPlaying(true);
  }, [canAnimate, visible, tabVisible]);

  useEffect(() => {
    if (!playing) return;
    if (!canAnimate || !visible || !tabVisible) { stop(); return; }
    const duration = 8500;
    const start = performance.now() - progressRef.current / 100 * duration;
    let previous = 0;
    const tick = now => {
      const value = ((now - start) % duration) / duration * 100;
      if (now - previous >= 32) { previous = now; setProgress(Math.round(value * 10) / 10); }
      playFrame.current = requestAnimationFrame(tick);
    };
    playFrame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(playFrame.current);
  }, [playing, canAnimate, visible, tabVisible]);

  return <section className="trace-ink-layers" id="trace-print-layers" ref={root} aria-labelledby={titleId}>
    <div className="trace-shell">
      <div className="il-heading"><div><span className="trace-kicker">CHẠM VÀO MỘT LỚP MÀU</span><h2 id={titleId}>Từng lớp màu.<br /><em>Một bức tranh.</em></h2></div><p>Kéo thanh trượt, ngắm những mảng màu lần lượt chạm giấy. Một cách khác để khám phá <strong>{name}</strong>.</p></div>
      <div className="il-workbench">
        <div className="il-artwork"><div className="il-sheet-top"><span><Layers3 size={15} /> BÀN IN MÀU</span><span>{name}</span></div>
          <div className="il-board" style={model ? { '--il-paper': `rgb(${model.paper.join(' ')})` } : undefined}>
            <div className="il-paper-back" aria-hidden="true" />
            <div className="il-sheet"><canvas ref={canvas} width="960" height="720" role="img" aria-label={`Mô phỏng các lớp in ${name}: ${current.name}, ${Math.round(progress)}%`} />
              <span className="il-registration il-registration-tl" aria-hidden="true" /><span className="il-registration il-registration-tr" aria-hidden="true" /><span className="il-registration il-registration-bl" aria-hidden="true" /><span className="il-registration il-registration-br" aria-hidden="true" />
              {!ready && <div className="il-loading" role={error ? 'alert' : 'status'}>{error ? <ImageOff size={30} strokeWidth={1} /> : <Layers3 size={30} strokeWidth={1} />}<p>{error || (seen ? 'Đang chuẩn bị giấy và các lớp màu…' : 'Một bức tranh đang chờ bạn mở màu.')}</p>{error && src && <button type="button" onClick={() => setAttempt(value => value + 1)}><RotateCcw size={15} /> Thử tải lại</button>}</div>}
            </div>
            <div className="il-sheet-bottom"><span>{progress >= 100 ? 'MÀU ĐÃ ĐỦ. NÉT ĐÃ THÀNH.' : 'MỘT NÉT IN ĐANG ĐƯỢC MỞ RA'}</span><span aria-hidden="true">✳</span></div>
          </div>
          <div className="il-slider-head"><label htmlFor={rangeId}>Kéo để mở từng lớp in</label><output htmlFor={rangeId} aria-live="off">{Math.round(progress)}<span>%</span></output></div>
          <div className="il-range-wrap"><input id={rangeId} className="il-range" type="range" min="0" max="100" step="0.1" value={progress} onChange={event => change(Number(event.target.value))} disabled={!ready || stages.length <= 1} aria-describedby={hintId} aria-valuetext={progress === 0 ? 'Nền giấy' : progress === 100 ? 'Bản in hoàn chỉnh' : `${current.name}, ${Math.round(progress)} phần trăm hành trình in`} style={{ '--il-progress': `${progress}%` }} /></div>
          <div className="il-range-ends"><span>Nền giấy</span><GripHorizontal size={17} aria-hidden="true" /><span>Bản in hoàn chỉnh</span></div>
        </div>
        <aside className="il-ink-side" aria-label="Các lớp màu"><div className="il-current"><span className="il-small-label">{progress >= 100 ? 'BẢN IN HOÀN CHỈNH' : 'LỚP MÀU ĐANG XEM'}</span><h3 aria-live="polite" aria-atomic="true">{progress >= 100 ? 'Thành tranh.' : current.name + '.'}</h3><p>{progress >= 100 ? 'Những lớp màu đã gặp nhau. Một bức tranh hiện ra từ nền giấy.' : current.note}</p></div>
          <div className="il-passes">{stages.map((ink, index) => <button type="button" key={ink.id} className={'il-pass' + (active === index ? ' is-current' : '') + (active > index ? ' is-printed' : '')} disabled={!ready} aria-current={active === index ? 'step' : undefined} onClick={() => change(stages.length <= 1 ? 0 : index / (stages.length - 1) * 100)} aria-label={`Xem lớp ${ink.name}`}>
            <span className="il-swatch" style={{ '--il-ink': ink.color }}>{active > index && <Check size={15} />}</span><span>{ink.name}</span><span className="il-pass-caption">{active === index ? 'Đang xem' : active > index ? 'Đã hiện' : ''}</span>
          </button>)}</div>
          <div className="il-actions"><button type="button" className="il-play" disabled={!canAnimate} aria-pressed={playing} onClick={() => playing ? stop() : setPlaying(true)}>{playing ? <Pause size={17} /> : <Play size={17} />}<span>{playing ? 'Tạm dừng in' : progress >= 100 ? 'Xem in lại' : 'Xem in tự động'}</span></button><button type="button" className="il-reset" disabled={!ready} onClick={() => change(0)} aria-label="In lại từ nền giấy"><RotateCcw size={18} /></button></div>
          <p className="il-motion-hint">{!motion ? 'Đang giảm chuyển động. Bạn vẫn có thể kéo thanh trượt hoặc chọn từng lớp màu.' : 'Bạn có thể chọn một lớp màu hoặc để bức tranh tự hiện ra.'}</p>
        </aside>
      </div>
      <p className="il-note" id={hintId}><Sparkles size={16} /><span>Ảnh tranh đại diện được lấy từ kho tác phẩm. Các lớp màu và thứ tự hiển thị mang tính minh họa.</span></p>
    </div>
  </section>;
}
