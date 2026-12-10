// Canonical instrument identity, provider-specific symbol mapping and market-hours helpers.
import { MARKETS } from './config.js';

const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;

/**
 * Parse free-form user input ("thyao", "THYAO.IS", "brk.b") into { symbol, market }.
 * A ".IS" suffix forces BIST; otherwise `market` (default 'US') is used.
 * Returns null when the input is not a plausible ticker.
 */
export function parseInstrument(input, market = 'US') {
  let s = String(input ?? '').trim().toUpperCase().replace(/\s+/g, '');
  let m = market === 'BIST' ? 'BIST' : 'US';
  if (s.endsWith('.IS')) {
    s = s.slice(0, -3);
    m = 'BIST';
  }
  if (!SYMBOL_RE.test(s)) return null;
  if (m === 'BIST' && !/^[A-Z0-9]{2,8}$/.test(s)) return null;
  return { symbol: s, market: m };
}

export const instrumentId = ({ symbol, market }) => `${market}:${symbol}`;

export function fromId(id) {
  const [market, symbol] = String(id).split(':');
  return MARKETS[market] && symbol ? { symbol, market } : null;
}

export const yahooSymbol = ({ symbol, market }) =>
  market === 'BIST' ? `${symbol}.IS` : symbol.replace(/\./g, '-');

export const currencyOf = (market) => MARKETS[market]?.currency ?? 'USD';

/** Minutes-since-midnight and weekday of `date` in the market's time zone. */
function localClock(tz, date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hour12: false, weekday: 'short', hour: '2-digit', minute: '2-digit',
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  const hour = Number(get('hour')) % 24;
  return { weekday: get('weekday'), minutes: hour * 60 + Number(get('minute')) };
}

/** True during regular weekday session hours (public holidays are not modelled). */
export function isMarketOpen(market, date = new Date()) {
  const cfg = MARKETS[market];
  if (!cfg) return false;
  const { weekday, minutes } = localClock(cfg.tz, date);
  if (weekday === 'Sat' || weekday === 'Sun') return false;
  const open = cfg.open[0] * 60 + cfg.open[1];
  const close = cfg.close[0] * 60 + cfg.close[1];
  return minutes >= open && minutes < close;
}
