// Volatility, drawdown, expected-move cones and lognormal probabilities.
export const TRADING_DAYS = 252;
export const HORIZONS = [
  { key: '1w', label: '1 hafta', days: 5 },
  { key: '1m', label: '1 ay', days: 21 },
  { key: '3m', label: '3 ay', days: 63 },
];

export function logReturns(closes) {
  const out = [];
  for (let i = 1; i < closes.length; i++) out.push(Math.log(closes[i] / closes[i - 1]));
  return out;
}

export function mean(xs) {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}

/** Sample standard deviation (n − 1). */
export function stdev(xs) {
  if (xs.length < 2) return NaN;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Annualized historical volatility of the last n daily log returns (decimal, e.g. 0.32). */
export function historicalVol(closes, n) {
  const r = logReturns(closes);
  if (r.length < n) return null;
  return stdev(r.slice(-n)) * Math.sqrt(TRADING_DAYS);
}

/** HV(n) at every bar (null until defined). Used for percentile ranking. */
export function rollingHV(closes, n) {
  const r = logReturns(closes);
  const out = new Array(closes.length).fill(null);
  for (let i = n; i < closes.length; i++) out[i] = stdev(r.slice(i - n, i)) * Math.sqrt(TRADING_DAYS);
  return out;
}

/** Linear-interpolated quantile of a numeric array, p ∈ [0, 1]. */
export function quantile(xs, p) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * p;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

/** Percent of values ≤ v (0–100). */
export function percentileRank(values, v) {
  const xs = values.filter((x) => x !== null && Number.isFinite(x));
  if (!xs.length || !Number.isFinite(v)) return null;
  return (100 * xs.filter((x) => x <= v).length) / xs.length;
}

/** Maximum drawdown over the series and the current drawdown from the running peak. */
export function drawdown(closes) {
  let peak = -Infinity, peakIdx = 0, maxDD = 0, ddPeak = 0, ddTrough = 0;
  for (let i = 0; i < closes.length; i++) {
    if (closes[i] > peak) { peak = closes[i]; peakIdx = i; }
    const dd = closes[i] / peak - 1;
    if (dd < maxDD) { maxDD = dd; ddPeak = peakIdx; ddTrough = i; }
  }
  return { max: maxDD, peakIdx: ddPeak, troughIdx: ddTrough, current: closes.length ? closes.at(-1) / peak - 1 : 0 };
}

/** Zero-drift lognormal band: price · exp(±k · σ · √(h/252)). */
export function band(price, sigma, days, k) {
  const s = k * sigma * Math.sqrt(days / TRADING_DAYS);
  return [price * Math.exp(-s), price * Math.exp(s)];
}

/** 1σ / 2σ bands for the standard horizons. */
export function expectedMove(price, sigma, horizons = HORIZONS) {
  return horizons.map((hz) => ({
    ...hz,
    s1: band(price, sigma, hz.days, 1),
    s2: band(price, sigma, hz.days, 2),
    movePct: (Math.exp(sigma * Math.sqrt(hz.days / TRADING_DAYS)) - 1) * 100,
  }));
}

/** Cone for charting: one point per future trading day d = 1…days. */
export function coneSeries(price, sigma, days = 63) {
  return Array.from({ length: days }, (_, i) => {
    const d = i + 1;
    const [l1, u1] = band(price, sigma, d, 1);
    const [l2, u2] = band(price, sigma, d, 2);
    return { d, l1, u1, l2, u2 };
  });
}

/**
 * Empirical cone: quantiles of all overlapping h-day log returns in history, applied to price.
 * Honest about fat tails; needs at least ~3× h observations to mean anything.
 */
export function empiricalMove(closes, price, days) {
  const rets = [];
  for (let i = days; i < closes.length; i++) rets.push(Math.log(closes[i] / closes[i - days]));
  if (rets.length < Math.max(30, 3 * days)) return null;
  const q = (p) => price * Math.exp(quantile(rets, p));
  return { days, n: rets.length, p2_5: q(0.025), p16: q(0.16), p50: q(0.5), p84: q(0.84), p97_5: q(0.975) };
}

/** Standard normal CDF (Abramowitz–Stegun 7.1.26 via erf, |error| < 1.5e-7). */
export function normCdf(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t
    * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}

/** P(close after `days` > target) under the zero-drift lognormal model. */
export function probAbove(price, target, sigma, days) {
  const s = sigma * Math.sqrt(days / TRADING_DAYS);
  if (!(s > 0) || !(target > 0)) return null;
  return 1 - normCdf(Math.log(target / price) / s);
}

export function probBelow(price, target, sigma, days) {
  const p = probAbove(price, target, sigma, days);
  return p === null ? null : 1 - p;
}

/**
 * P(price touches `level` at any time within `days`) — reflection principle for driftless
 * Brownian motion: ≈ 2 × P(close beyond level). Capped at 1.
 */
export function probTouch(price, level, sigma, days) {
  const p = level >= price ? probAbove(price, level, sigma, days) : probBelow(price, level, sigma, days);
  return p === null ? null : Math.min(1, 2 * p);
}
