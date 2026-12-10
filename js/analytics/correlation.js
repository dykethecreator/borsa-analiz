// Pearson correlation of daily log returns, aligned by calendar date in each market's time zone.
import { dateKey } from '../providers/normalize.js';

/** Map YYYY-MM-DD → daily log return. */
export function returnsByDate(candles, market) {
  const m = new Map();
  for (let i = 1; i < candles.length; i++) {
    m.set(dateKey(candles[i].t, market), Math.log(candles[i].c / candles[i - 1].c));
  }
  return m;
}

export function pearson(xs, ys) {
  const n = xs.length;
  if (n < 3 || n !== ys.length) return null;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx, dy = ys[i] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Correlation over the most recent `window` dates both series traded. */
export function correlate(a, b, window = 90) {
  const dates = [...a.keys()].filter((d) => b.has(d)).sort().slice(-window);
  return { rho: pearson(dates.map((d) => a.get(d)), dates.map((d) => b.get(d))), n: dates.length };
}

/**
 * @param items [{ id, market, candles }]
 * @returns { ids, matrix: (number|null)[][], n: number[][], pairs: [{ a, b, rho, n, crossMarket }] (sorted by |ρ| desc) }
 */
export function correlationMatrix(items, window = 90) {
  const rets = items.map((it) => returnsByDate(it.candles ?? [], it.market));
  const k = items.length;
  const matrix = Array.from({ length: k }, () => new Array(k).fill(null));
  const nMat = Array.from({ length: k }, () => new Array(k).fill(0));
  const pairs = [];
  for (let i = 0; i < k; i++) {
    matrix[i][i] = 1;
    for (let j = i + 1; j < k; j++) {
      const { rho, n } = correlate(rets[i], rets[j], window);
      matrix[i][j] = matrix[j][i] = rho;
      nMat[i][j] = nMat[j][i] = n;
      if (rho !== null && n >= 20) {
        pairs.push({ a: items[i].id, b: items[j].id, rho, n, crossMarket: items[i].market !== items[j].market });
      }
    }
  }
  pairs.sort((p, q) => Math.abs(q.rho) - Math.abs(p.rho));
  return { ids: items.map((it) => it.id), matrix, n: nMat, pairs };
}

export const HIGH_CORRELATION = 0.7;
