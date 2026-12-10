// Technical indicators. Pure functions over arrays; outputs align with inputs (index i ↔ bar i)
// and hold null where the indicator is not yet defined. Smoothing conventions follow TA-Lib:
// Wilder-smoothed RSI/ATR/ADX seeded with simple averages; EMA seeded with an SMA.

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export function sma(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

/** EMA with alpha 2/(n+1), seeded by the SMA of the first n defined values. Skips leading nulls. */
export function ema(values, n) {
  const out = new Array(values.length).fill(null);
  const k = 2 / (n + 1);
  let start = values.findIndex(isNum);
  if (start < 0 || values.length - start < n) return out;
  let prev = 0;
  for (let i = start; i < start + n; i++) prev += values[i];
  prev /= n;
  out[start + n - 1] = prev;
  for (let i = start + n; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Population standard deviation over a trailing window (Bollinger convention). */
export function rollingStd(values, n) {
  const out = new Array(values.length).fill(null);
  for (let i = n - 1; i < values.length; i++) {
    let mean = 0;
    for (let j = i - n + 1; j <= i; j++) mean += values[j];
    mean /= n;
    let ss = 0;
    for (let j = i - n + 1; j <= i; j++) ss += (values[j] - mean) ** 2;
    out[i] = Math.sqrt(ss / n);
  }
  return out;
}

/** RSI (Wilder). First value at index n. */
export function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= n; loss /= n;
  const value = () => (loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  out[n] = value();
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = value();
  }
  return out;
}

/** MACD line (EMA fast − EMA slow), signal (EMA of MACD), histogram. */
export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const ef = ema(closes, fast), es = ema(closes, slow);
  const line = closes.map((_, i) => (isNum(ef[i]) && isNum(es[i]) ? ef[i] - es[i] : null));
  const sig = ema(line, signal);
  const hist = line.map((v, i) => (isNum(v) && isNum(sig[i]) ? v - sig[i] : null));
  return { line, signal: sig, hist };
}

/** Bollinger Bands (n, k·σ) and bandwidth (upper − lower) / middle. */
export function bollinger(closes, n = 20, k = 2) {
  const mid = sma(closes, n);
  const sd = rollingStd(closes, n);
  const upper = mid.map((m, i) => (m === null ? null : m + k * sd[i]));
  const lower = mid.map((m, i) => (m === null ? null : m - k * sd[i]));
  const width = mid.map((m, i) => (m === null || m === 0 ? null : (upper[i] - lower[i]) / m));
  return { mid, upper, lower, width };
}

/** True range; TR[0] is undefined (needs a previous close) and set to null. */
export function trueRange(candles) {
  return candles.map((c, i) => {
    if (i === 0) return null;
    const pc = candles[i - 1].c;
    return Math.max(c.h - c.l, Math.abs(c.h - pc), Math.abs(c.l - pc));
  });
}

/** ATR (Wilder). First value at index n = mean(TR[1..n]). */
export function atr(candles, n = 14) {
  const tr = trueRange(candles);
  const out = new Array(candles.length).fill(null);
  if (candles.length <= n) return out;
  let a = 0;
  for (let i = 1; i <= n; i++) a += tr[i];
  a /= n;
  out[n] = a;
  for (let i = n + 1; i < candles.length; i++) {
    a = (a * (n - 1) + tr[i]) / n;
    out[i] = a;
  }
  return out;
}

/** ADX with +DI/−DI (Wilder). DI from index n, ADX from index 2n − 1. */
export function adx(candles, n = 14) {
  const len = candles.length;
  const plusDI = new Array(len).fill(null);
  const minusDI = new Array(len).fill(null);
  const adxOut = new Array(len).fill(null);
  if (len < 2 * n) return { adx: adxOut, plusDI, minusDI };
  const tr = trueRange(candles);
  const pdm = new Array(len).fill(0), mdm = new Array(len).fill(0);
  for (let i = 1; i < len; i++) {
    const up = candles[i].h - candles[i - 1].h;
    const down = candles[i - 1].l - candles[i].l;
    pdm[i] = up > down && up > 0 ? up : 0;
    mdm[i] = down > up && down > 0 ? down : 0;
  }
  let sTR = 0, sP = 0, sM = 0;
  for (let i = 1; i <= n; i++) { sTR += tr[i]; sP += pdm[i]; sM += mdm[i]; }
  const dx = new Array(len).fill(null);
  for (let i = n; i < len; i++) {
    if (i > n) {
      sTR = sTR - sTR / n + tr[i];
      sP = sP - sP / n + pdm[i];
      sM = sM - sM / n + mdm[i];
    }
    const p = sTR === 0 ? 0 : (100 * sP) / sTR;
    const m = sTR === 0 ? 0 : (100 * sM) / sTR;
    plusDI[i] = p; minusDI[i] = m;
    dx[i] = p + m === 0 ? 0 : (100 * Math.abs(p - m)) / (p + m);
  }
  let a = 0;
  for (let i = n; i < 2 * n; i++) a += dx[i];
  a /= n;
  adxOut[2 * n - 1] = a;
  for (let i = 2 * n; i < len; i++) {
    a = (a * (n - 1) + dx[i]) / n;
    adxOut[i] = a;
  }
  return { adx: adxOut, plusDI, minusDI };
}

/** Volume relative to the average of the previous n bars (today excluded so a spike can't dilute itself). */
export function volumeRatio(volumes, n = 20) {
  return volumes.map((v, i) => {
    if (i < n) return null;
    let s = 0;
    for (let j = i - n; j < i; j++) s += volumes[j];
    const avg = s / n;
    return avg > 0 ? v / avg : null;
  });
}

export const last = (arr) => {
  for (let i = arr.length - 1; i >= 0; i--) if (isNum(arr[i])) return arr[i];
  return null;
};
