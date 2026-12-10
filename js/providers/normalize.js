// Helpers shared by provider adapters to produce the canonical Quote / Series shapes.
import { MARKETS } from '../config.js';
import { ProviderError } from '../net.js';

export const finite = (v) => (typeof v === 'number' ? v : Number(v));
const ok = (v) => Number.isFinite(v);

/** YYYY-MM-DD of timestamp `t` (ms) in the market's exchange time zone. */
export function dateKey(t, market) {
  const tz = MARKETS[market]?.tz ?? 'UTC';
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(t));
}

/** "2026-12-09" or "2026-12-09 15:30:00" → ms. Date-only values map to 12:00 UTC so the
 *  calendar date is identical in Istanbul and New York. */
export function parseDateString(s, tzOffsetMinutes = 0) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(s).trim());
  if (!m) return NaN;
  const [, y, mo, d, hh, mi, ss] = m;
  if (hh === undefined) return Date.UTC(+y, +mo - 1, +d, 12);
  return Date.UTC(+y, +mo - 1, +d, +hh, +mi, +(ss ?? 0)) - tzOffsetMinutes * 60_000;
}

/** Drop incomplete rows, coerce numbers, enforce OHLC consistency, sort ascending, dedupe by time. */
export function cleanCandles(rows) {
  const out = [];
  for (const r of rows) {
    const t = finite(r.t), c = finite(r.c);
    if (!ok(t) || !ok(c) || c <= 0) continue;
    let o = finite(r.o), h = finite(r.h), l = finite(r.l);
    const v = finite(r.v);
    if (!ok(o) || o <= 0) o = c;
    if (!ok(h) || h <= 0) h = Math.max(o, c);
    if (!ok(l) || l <= 0) l = Math.min(o, c);
    out.push({ t, o, h: Math.max(h, o, c), l: Math.min(l, o, c), c, v: ok(v) && v >= 0 ? v : 0 });
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((c, i) => i === 0 || c.t !== out[i - 1].t);
}

/** Build a Quote from daily candles when a provider gives no explicit quote. */
export function quoteFromCandles(candles, market, extra = {}) {
  if (!candles.length) throw new ProviderError('empty', 'Boş veri');
  const last = candles.at(-1);
  const prev = candles.length > 1 ? candles.at(-2) : null;
  return finalizeQuote({
    price: last.c, prevClose: prev?.c ?? null, dayHigh: last.h, dayLow: last.l, volume: last.v,
    time: last.t, ...extra,
  }, candles, market);
}

/** Fill derived fields (change, %, 52w) and validate. */
export function finalizeQuote(q, candles, market) {
  const price = finite(q.price);
  if (!ok(price) || price <= 0) throw new ProviderError('empty', 'Fiyat yok');
  const prevClose = ok(finite(q.prevClose)) && q.prevClose > 0 ? finite(q.prevClose) : null;
  const change = prevClose ? price - prevClose : null;
  const yearAgo = Date.now() - 365 * 86400_000;
  const lastYear = (candles ?? []).filter((c) => c.t >= yearAgo);
  const w52High = ok(finite(q.w52High)) ? finite(q.w52High) : lastYear.length ? Math.max(...lastYear.map((c) => c.h)) : null;
  const w52Low = ok(finite(q.w52Low)) ? finite(q.w52Low) : lastYear.length ? Math.min(...lastYear.map((c) => c.l)) : null;
  return {
    price, prevClose, change,
    changePct: prevClose ? (change / prevClose) * 100 : null,
    dayHigh: ok(finite(q.dayHigh)) ? finite(q.dayHigh) : null,
    dayLow: ok(finite(q.dayLow)) ? finite(q.dayLow) : null,
    volume: ok(finite(q.volume)) ? finite(q.volume) : null,
    currency: q.currency || MARKETS[market]?.currency || 'USD',
    name: q.name || '',
    exchange: q.exchange || market,
    time: ok(finite(q.time)) ? finite(q.time) : Date.now(),
    w52High, w52Low,
  };
}

/** Make today's daily candle reflect the latest quote (providers often lag one tick). */
export function mergeQuoteIntoSeries(series, quote, market) {
  if (!series?.candles?.length || !quote) return series;
  const candles = series.candles.slice();
  const last = candles.at(-1);
  if (dateKey(last.t, market) !== dateKey(quote.time, market)) return series;
  candles[candles.length - 1] = {
    ...last, c: quote.price, h: Math.max(last.h, quote.price), l: Math.min(last.l, quote.price),
  };
  return { ...series, candles };
}

/** Only allow http(s) links from remote news feeds. */
export function safeUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}
