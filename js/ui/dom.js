// Tiny DOM + formatting helpers. All text goes through textContent — never innerHTML with data.

/**
 * h('div', { class: 'card', onclick: fn, dataset: { id } }, child, 'text', [more])
 * Children may be nodes, strings/numbers, arrays, or null/false (skipped).
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Inline SVG sparkline of closes. */
export function sparkline(values, { width = 96, height = 32, up } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('class', 'spark');
  svg.setAttribute('aria-hidden', 'true');
  if (!values || values.length < 2) return svg;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) =>
    `${((i / (values.length - 1)) * width).toFixed(1)},${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`);
  const line = document.createElementNS(SVG_NS, 'polyline');
  line.setAttribute('points', pts.join(' '));
  line.setAttribute('class', up ? 'spark-up' : 'spark-down');
  svg.append(line);
  return svg;
}

const nfCache = new Map();
function nf(opts) {
  const key = JSON.stringify(opts);
  if (!nfCache.has(key)) nfCache.set(key, new Intl.NumberFormat('tr-TR', opts));
  return nfCache.get(key);
}

export function fmtPrice(v, currency) {
  if (!Number.isFinite(v)) return '—';
  const digits = v >= 1000 ? 2 : v >= 1 ? 2 : 4;
  return nf({ style: 'currency', currency: currency || 'USD', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
}

export function fmtNum(v, digits = 2) {
  return Number.isFinite(v) ? nf({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v) : '—';
}

export function fmtPct(v, digits = 2) {
  if (!Number.isFinite(v)) return '—';
  return `${v > 0 ? '+' : ''}${nf({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v)}%`;
}

export function fmtCompact(v) {
  return Number.isFinite(v) ? nf({ notation: 'compact', maximumFractionDigits: 1 }).format(v) : '—';
}

export function fmtAge(ms) {
  if (!Number.isFinite(ms)) return 'veri yok';
  const s = Math.round(ms / 1000);
  if (s < 45) return 'az önce';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} dk önce`;
  const hr = Math.round(m / 60);
  if (hr < 24) return `${hr} sa önce`;
  return `${Math.round(hr / 24)} gün önce`;
}

export function fmtTime(t) {
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) : '—';
}

export const signClass = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : 'flat');

let toastHost;
/** Transient message at the top of the screen. kind: 'info' | 'warn' | 'alert' */
export function toast(message, kind = 'info', ms = 4000) {
  toastHost ??= document.getElementById('toasts');
  const el = h('div', { class: `toast toast-${kind}`, role: 'status' }, message);
  toastHost.append(el);
  setTimeout(() => el.classList.add('out'), ms);
  setTimeout(() => el.remove(), ms + 400);
}

/** SVG element helper (attributes only; children may be nodes/arrays/null). */
export function svgEl(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v);
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function fmtDate(t, intraday = false) {
  if (!Number.isFinite(t)) return '—';
  const d = new Date(t);
  return intraday
    ? d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: '2-digit' });
}

/** Number from a user-typed string; accepts Turkish decimal comma. null when empty/invalid. */
export function parseNum(v) {
  const s = String(v ?? '').trim().replace(/\s/g, '');
  if (!s) return null;
  // "1.234,56" → 1234.56 ; "1234,56" → 1234.56 ; "1234.56" → 1234.56
  const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(norm);
  return Number.isFinite(n) ? n : null;
}

/** Debounced fn; `.flush()` runs a pending call immediately (no-op if nothing is pending). */
export function debounce(fn, ms) {
  let t = null;
  let pending = null;
  const d = (...args) => {
    clearTimeout(t);
    pending = args;
    t = setTimeout(() => { const a = pending; pending = null; fn(...a); }, ms);
  };
  d.flush = () => {
    if (!pending) return;
    clearTimeout(t);
    const a = pending; pending = null;
    fn(...a);
  };
  return d;
}

/** Money with currency symbol, compact digits for large values. */
export function fmtMoney(v, currency, digits) {
  if (!Number.isFinite(v)) return '—';
  const d = digits ?? (Math.abs(v) >= 1000 ? 0 : 2);
  return nf({ style: 'currency', currency: currency || 'TRY', minimumFractionDigits: d, maximumFractionDigits: d }).format(v);
}
