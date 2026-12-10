// Support / resistance from fractal swing points, clustered within a fraction of ATR.

/** Swing highs/lows: bar i whose high (low) is the strict extreme of the window [i−w, i+w]. */
export function swingPoints(candles, w = 5) {
  const points = [];
  for (let i = w; i < candles.length - w; i++) {
    let isHigh = true, isLow = true;
    for (let j = i - w; j <= i + w; j++) {
      if (j === i) continue;
      if (candles[j].h >= candles[i].h) isHigh = false;
      if (candles[j].l <= candles[i].l) isLow = false;
      if (!isHigh && !isLow) break;
    }
    if (isHigh) points.push({ i, t: candles[i].t, price: candles[i].h, kind: 'high' });
    if (isLow) points.push({ i, t: candles[i].t, price: candles[i].l, kind: 'low' });
  }
  return points;
}

/** Greedy 1-D clustering: consecutive sorted prices within `tol` of the running cluster mean. */
export function clusterLevels(points, tol) {
  const sorted = [...points].sort((a, b) => a.price - b.price);
  const clusters = [];
  for (const p of sorted) {
    const c = clusters.at(-1);
    if (c && Math.abs(p.price - c.price) <= tol) {
      c.members.push(p);
      c.price = c.members.reduce((s, m) => s + m.price, 0) / c.members.length;
    } else {
      clusters.push({ price: p.price, members: [p] });
    }
  }
  return clusters.map((c) => ({
    price: c.price,
    touches: c.members.length,
    lastT: Math.max(...c.members.map((m) => m.t)),
    lastI: Math.max(...c.members.map((m) => m.i)),
  }));
}

/**
 * Strongest levels below (support) and above (resistance) the current price.
 * score = touches × proximity, proximity = 1 / (1 + distance / ATR).
 */
export function supportResistance(candles, { price, atr, lookback = 252, w = 5, tolAtr = 0.5, count = 2 } = {}) {
  const recent = candles.slice(-lookback);
  if (recent.length < 2 * w + 1 || !(atr > 0)) return { supports: [], resistances: [] };
  const levels = clusterLevels(swingPoints(recent, w), tolAtr * atr).map((l) => ({
    ...l,
    distPct: (l.price / price - 1) * 100,
    score: l.touches / (1 + Math.abs(l.price - price) / atr),
  }));
  const pick = (arr) => arr.sort((a, b) => b.score - a.score).slice(0, count).sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct));
  return {
    supports: pick(levels.filter((l) => l.price < price)),
    resistances: pick(levels.filter((l) => l.price > price)),
  };
}
