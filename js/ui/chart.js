// Self-contained SVG price chart: line/candles, Bollinger band, SMA50, forward 1σ/2σ cone,
// horizontal level lines and a touch/mouse crosshair. No external library, works offline.
import { svgEl, fmtDate, fmtNum } from './dom.js';

let gradSeq = 0;

/** "Nice" axis ticks covering [min, max]. */
export function niceTicks(min, max, count = 4) {
  const span = max - min;
  if (!(span > 0)) return [min];
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const err = raw / mag;
  const step = mag * (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1);
  const out = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

/**
 * Compute the y-domain. Level lines far outside the data (>30% away) are dropped instead of
 * squashing the chart; returns the kept lines too.
 */
export function yDomain(candles, { cone = [], bands = [], hlines = [] } = {}) {
  let lo = Infinity, hi = -Infinity;
  for (const c of candles) { if (c.l < lo) lo = c.l; if (c.h > hi) hi = c.h; }
  for (const p of cone) { lo = Math.min(lo, p.l2); hi = Math.max(hi, p.u2); }
  for (const v of bands) if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const kept = hlines.filter((l) => Number.isFinite(l.price) && l.price >= lo * 0.7 && l.price <= hi * 1.3);
  for (const l of kept) { lo = Math.min(lo, l.price); hi = Math.max(hi, l.price); }
  const pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.01 || 1;
  return { lo: lo - pad, hi: hi + pad, kept };
}

/**
 * @param o {
 *   candles: [{t,o,h,l,c,v}] (already sliced to the visible range),
 *   width, height, mode: 'line'|'candle', intraday,
 *   overlays: { sma50?: number[], bbUpper?: number[], bbLower?: number[] } aligned with candles,
 *   cone: [{d,l1,u1,l2,u2}] future points (optional),
 *   hlines: [{ price, kind: 'stop'|'target'|'entry'|'support'|'resistance'|'alert', label }],
 * }
 */
export function priceChart(o) {
  const { candles, width = 360, height = 240, mode = 'line', intraday = false, overlays = {}, cone = [], hlines = [] } = o;
  const svg = svgEl('svg', {
    class: 'chart', viewBox: `0 0 ${width} ${height}`, width, height, role: 'img',
    'aria-label': 'Fiyat grafiği',
  });
  if (!candles?.length) {
    svg.append(svgEl('text', { x: width / 2, y: height / 2, class: 'chart-empty', 'text-anchor': 'middle' }, 'Grafik verisi yok'));
    return svg;
  }

  const padL = 4, padR = 54, padT = 26, padB = 20;
  const n = candles.length;
  const D = cone.length;
  const slots = n + D;
  const plotW = width - padL - padR, plotH = height - padT - padB;
  const x = (i) => padL + (slots <= 1 ? plotW / 2 : (i * plotW) / (slots - 1));
  const bandVals = [...(overlays.bbUpper ?? []), ...(overlays.bbLower ?? [])];
  const { lo, hi, kept } = yDomain(candles, { cone, bands: bandVals, hlines });
  const y = (v) => padT + (1 - (v - lo) / (hi - lo)) * plotH;
  const last = candles.at(-1);
  const up = last.c >= candles[0].c;
  const gid = `g${++gradSeq}`;

  svg.append(svgEl('defs', {},
    svgEl('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 },
      svgEl('stop', { offset: '0%', class: up ? 'grad-up-0' : 'grad-down-0' }),
      svgEl('stop', { offset: '100%', class: 'grad-end' }))));

  // Grid + y labels
  const grid = svgEl('g', { class: 'chart-grid' });
  for (const t of niceTicks(lo, hi, 4)) {
    grid.append(svgEl('line', { x1: padL, x2: padL + plotW, y1: y(t), y2: y(t) }),
      svgEl('text', { x: width - padR + 6, y: y(t) + 3.5, class: 'axis' }, fmtNum(t, t >= 1000 ? 0 : 2)));
  }
  // x labels: first (left-aligned), middle, last (right-aligned at "now") — never overlapping
  const spanDays = (last.t - candles[0].t) / 86400_000;
  const axisDate = (t) => {
    if (intraday) return fmtDate(t, true);
    const d = new Date(t);
    return spanDays > 120
      ? d.toLocaleDateString('tr-TR', { month: 'short', year: '2-digit' })
      : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' });
  };
  const xIdx = n > 2 ? [0, Math.round((n - 1) / 2), n - 1] : [0, n - 1];
  [...new Set(xIdx)].forEach((i, k, arr) => grid.append(svgEl('text', {
    x: x(i), y: height - 5, class: 'axis', 'text-anchor': k === 0 ? 'start' : k === arr.length - 1 ? 'end' : 'middle',
  }, axisDate(candles[i].t))));
  if (D) {
    grid.append(svgEl('line', { x1: x(n - 1), x2: x(n - 1), y1: padT, y2: padT + plotH, class: 'now-line' }),
      svgEl('text', { x: x(slots - 1), y: height - 5, class: 'axis', 'text-anchor': 'end' }, `+${D} gün`));
  }
  svg.append(grid);

  // Bollinger band area
  const bu = overlays.bbUpper, bl = overlays.bbLower;
  if (bu && bl) {
    const idx = candles.map((_, i) => i).filter((i) => Number.isFinite(bu[i]) && Number.isFinite(bl[i]));
    if (idx.length > 1) {
      const pts = [...idx.map((i) => `${x(i)},${y(bu[i])}`), ...idx.reverse().map((i) => `${x(i)},${y(bl[i])}`)];
      svg.append(svgEl('polygon', { points: pts.join(' '), class: 'bb-area' }));
    }
  }

  // Forward cone (2σ then 1σ on top), anchored at the last close
  if (D) {
    const poly = (lowKey, highKey, cls) => {
      const top = [`${x(n - 1)},${y(last.c)}`, ...cone.map((p, k) => `${x(n + k)},${y(p[highKey])}`)];
      const bottom = cone.map((p, k) => `${x(n + k)},${y(p[lowKey])}`).reverse();
      return svgEl('polygon', { points: [...top, ...bottom, `${x(n - 1)},${y(last.c)}`].join(' '), class: cls });
    };
    svg.append(poly('l2', 'u2', 'cone-2'), poly('l1', 'u1', 'cone-1'));
    const endP = cone.at(-1);
    for (const [v, cls] of [[endP.u2, 'cone-lbl'], [endP.l2, 'cone-lbl'], [endP.u1, 'cone-lbl'], [endP.l1, 'cone-lbl']]) {
      svg.append(svgEl('circle', { cx: x(slots - 1), cy: y(v), r: 1.8, class: cls }));
    }
  }

  // SMA50
  if (overlays.sma50) {
    const seg = candles.map((_, i) => (Number.isFinite(overlays.sma50[i]) ? `${x(i)},${y(overlays.sma50[i])}` : null)).filter(Boolean);
    if (seg.length > 1) svg.append(svgEl('polyline', { points: seg.join(' '), class: 'sma-line' }));
  }

  // Price
  if (mode === 'candle') {
    const bw = Math.max(1, Math.min(8, (plotW / slots) * 0.65));
    const g = svgEl('g', {});
    candles.forEach((c, i) => {
      const cls = c.c >= c.o ? 'cdl-up' : 'cdl-down';
      g.append(svgEl('line', { x1: x(i), x2: x(i), y1: y(c.h), y2: y(c.l), class: `${cls} wick` }));
      const top = y(Math.max(c.o, c.c)), bot = y(Math.min(c.o, c.c));
      g.append(svgEl('rect', { x: x(i) - bw / 2, y: top, width: bw, height: Math.max(0.8, bot - top), class: cls }));
    });
    svg.append(g);
  } else {
    const pts = candles.map((c, i) => `${x(i)},${y(c.c)}`);
    svg.append(
      svgEl('polygon', { points: [`${x(0)},${padT + plotH}`, ...pts, `${x(n - 1)},${padT + plotH}`].join(' '), fill: `url(#${gid})`, class: 'price-area' }),
      svgEl('polyline', { points: pts.join(' '), class: up ? 'price-line up' : 'price-line down' }),
    );
  }

  // Level lines. Drop a support/resistance line that duplicates a plan line (within 0.3%),
  // and shift labels sideways when they would overlap vertically.
  const planKinds = new Set(['stop', 'target', 'entry', 'cost', 'alert']);
  const lines = kept.filter((l) => planKinds.has(l.kind)
    || !kept.some((p) => planKinds.has(p.kind) && Math.abs(p.price / l.price - 1) < 0.003));
  const placed = [];
  for (const l of [...lines].sort((a, b) => b.price - a.price)) {
    const yy = y(l.price);
    const text = `${l.label} ${fmtNum(l.price, l.price >= 1000 ? 0 : 2)}`;
    const w = text.length * 5.6 + 6;
    let lx = padL + 2;
    while (placed.some((p) => Math.abs(p.y - yy) < 11 && lx < p.x + p.w && lx + w > p.x)) lx += 8;
    for (const p of placed) if (Math.abs(p.y - yy) < 11 && lx < p.x + p.w) lx = Math.max(lx, p.x + p.w);
    placed.push({ x: lx, y: yy, w });
    svg.append(svgEl('g', { class: `hl hl-${l.kind}` },
      svgEl('line', { x1: padL, x2: padL + plotW, y1: yy, y2: yy }),
      svgEl('text', { x: lx, y: yy - 3, class: 'hl-label' }, text)));
  }

  // Last price tag on the axis
  svg.append(svgEl('g', { class: 'last-tag' },
    svgEl('rect', { x: width - padR + 1, y: y(last.c) - 8, width: padR - 2, height: 16, rx: 4, class: up ? 'tag-up' : 'tag-down' }),
    svgEl('text', { x: width - padR + 6, y: y(last.c) + 4 }, fmtNum(last.c, last.c >= 1000 ? 0 : 2))));

  // Crosshair + readout
  const cross = svgEl('g', { class: 'cross', visibility: 'hidden' });
  const vline = svgEl('line', { y1: padT, y2: padT + plotH });
  const dot = svgEl('circle', { r: 3.5 });
  const readout = svgEl('text', { x: padL + 2, y: 14, class: 'readout' });
  cross.append(vline, dot);
  const defaultReadout = () => {
    const ch = (last.c / candles[0].c - 1) * 100;
    readout.textContent = `${fmtDate(candles[0].t, intraday)} → ${fmtDate(last.t, intraday)}  ${ch >= 0 ? '+' : ''}${fmtNum(ch, 1)}%`;
  };
  defaultReadout();
  svg.append(cross, readout);

  const hit = svgEl('rect', { x: padL, y: 0, width: plotW, height, class: 'hit' });
  const show = (ev) => {
    const r = svg.getBoundingClientRect();
    if (!r.width) return;
    const px = ((ev.clientX - r.left) * width) / r.width;
    const i = Math.max(0, Math.min(n - 1, Math.round(((px - padL) * (slots - 1)) / plotW)));
    const c = candles[i];
    vline.setAttribute('x1', x(i)); vline.setAttribute('x2', x(i));
    dot.setAttribute('cx', x(i)); dot.setAttribute('cy', y(c.c));
    cross.setAttribute('visibility', 'visible');
    const prev = i > 0 ? candles[i - 1].c : null;
    const chg = prev ? ` (${c.c >= prev ? '+' : ''}${fmtNum((c.c / prev - 1) * 100, 2)}%)` : '';
    readout.textContent = `${fmtDate(c.t, intraday)}  ${fmtNum(c.c)}${chg}  Y ${fmtNum(c.h)} D ${fmtNum(c.l)}`;
  };
  const hide = () => { cross.setAttribute('visibility', 'hidden'); defaultReadout(); };
  hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointermove', show);
  hit.addEventListener('pointerleave', hide);
  hit.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') setTimeout(hide, 1500); });
  svg.append(hit);
  return svg;
}
