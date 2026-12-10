// One-call analysis of a snapshot's daily series. Pure; memoized per snapshot (id + fetchedAt).
import { sma, rsi, macd, bollinger, atr, adx, volumeRatio, last } from './indicators.js';
import {
  historicalVol, rollingHV, percentileRank, drawdown, expectedMove, coneSeries, empiricalMove, HORIZONS,
} from './volatility.js';
import { supportResistance } from './levels.js';
import { classifyRegime } from './regime.js';

export const MIN_BARS = 30;
const YEAR = 252;
const memo = new Map();

/**
 * @param snap Snapshot with series.candles (ascending daily bars) and quote.price
 * @returns analysis object, or { insufficient: true, bars } when history is too short.
 */
export function analyze(snap) {
  const candles = snap?.series?.candles ?? [];
  if (candles.length < MIN_BARS) return { insufficient: true, bars: candles.length };
  const key = `${snap.id}|${snap.fetchedAt}|${candles.length}|${candles.at(-1).c}`;
  if (memo.has(key)) return memo.get(key);

  const closes = candles.map((c) => c.c);
  const volumes = candles.map((c) => c.v);
  const price = snap.quote?.price ?? closes.at(-1);
  const year = closes.slice(-YEAR);
  const notes = [];
  if (candles.length < 200) notes.push(`Yalnızca ${candles.length} günlük geçmiş var; SMA200 ve 1y yüzdelikleri eksik/kısa.`);

  // Volatility
  const hv20 = historicalVol(closes, 20);
  const hv60 = historicalVol(closes, 60);
  const hv252 = historicalVol(closes, Math.min(252, closes.length - 1));
  const hv20Series = rollingHV(closes, 20).slice(-YEAR);
  const hvPct = percentileRank(hv20Series, hv20);
  const sigma = hv60 ?? hv20;
  const atrSeries = atr(candles, 14);
  const atrNow = last(atrSeries);
  const dd = drawdown(year);

  // Trend / momentum
  const sma20 = last(sma(closes, 20));
  const sma50 = last(sma(closes, 50));
  const sma200 = closes.length >= 200 ? last(sma(closes, 200)) : null;
  const rsi14 = last(rsi(closes, 14));
  const m = macd(closes);
  const bb = bollinger(closes, 20, 2);
  const bbwNow = last(bb.width);
  const bbwPct = percentileRank(bb.width.slice(-YEAR), bbwNow);
  const dmi = adx(candles, 14);
  const volR = last(volumeRatio(volumes, 20));

  // 52-week
  const yearCandles = candles.slice(-YEAR);
  const w52High = Math.max(...yearCandles.map((c) => c.h));
  const w52Low = Math.min(...yearCandles.map((c) => c.l));

  const levels = supportResistance(candles, { price, atr: atrNow });

  const metrics = {
    price, sma50, sma200, adx: last(dmi.adx), plusDI: last(dmi.plusDI), minusDI: last(dmi.minusDI),
    rsi: rsi14, hvPct, bbwPct, volRatio: volR, ddFrom52wHigh: (price / w52High - 1) * 100,
  };

  const result = {
    insufficient: false,
    bars: candles.length,
    price,
    notes,
    vol: {
      hv20, hv60, hv252, hvPct, sigma,
      atr: atrNow, atrPct: atrNow ? (atrNow / price) * 100 : null,
      maxDrawdown: dd.max, currentDrawdown: dd.current,
    },
    cone: sigma ? expectedMove(price, sigma) : [],
    coneSeries: sigma ? coneSeries(price, sigma, 63) : [],
    empirical: HORIZONS.map((hz) => ({ ...hz, ...empiricalMove(closes, price, hz.days) })),
    trend: {
      sma20, sma50, sma200,
      distSma50Pct: sma50 ? (price / sma50 - 1) * 100 : null,
      distSma200Pct: sma200 ? (price / sma200 - 1) * 100 : null,
      adx: metrics.adx, plusDI: metrics.plusDI, minusDI: metrics.minusDI,
    },
    momentum: {
      rsi: rsi14,
      macd: last(m.line), macdSignal: last(m.signal), macdHist: last(m.hist),
      macdCross: crossDirection(m.line, m.signal),
    },
    bands: { upper: last(bb.upper), mid: last(bb.mid), lower: last(bb.lower), width: bbwNow, widthPct: bbwPct },
    volume: { ratio: volR, spike: volR !== null && volR >= 2 },
    range52w: {
      high: w52High, low: w52Low,
      fromHighPct: metrics.ddFrom52wHigh,
      fromLowPct: (price / w52Low - 1) * 100,
    },
    levels,
    regime: classifyRegime(metrics),
    series: { closes, sma20: sma(closes, 20), sma50: sma(closes, 50), bbUpper: bb.upper, bbLower: bb.lower },
  };
  memo.set(key, result);
  if (memo.size > 64) memo.delete(memo.keys().next().value);
  return result;
}

/** 'bull' if MACD crossed above signal in the last 3 bars, 'bear' if below, else null. */
function crossDirection(line, signal) {
  for (let i = line.length - 1; i >= Math.max(1, line.length - 3); i--) {
    const a0 = line[i - 1], b0 = signal[i - 1], a1 = line[i], b1 = signal[i];
    if ([a0, b0, a1, b1].some((v) => v === null)) return null;
    if (a0 <= b0 && a1 > b1) return 'bull';
    if (a0 >= b0 && a1 < b1) return 'bear';
  }
  return null;
}
