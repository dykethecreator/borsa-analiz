// Portfolio math: positions valued in their own currency and converted to a base currency
// (TRY or USD) with the USD/TRY rate. Pure functions.
import { currencyOf } from './symbols.js';

/** Convert between TRY and USD. Returns null when a needed rate is missing. */
export function convert(value, from, to, usdtry) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  if (from === to) return value;
  if (!(usdtry > 0)) return null;
  if (from === 'USD' && to === 'TRY') return value * usdtry;
  if (from === 'TRY' && to === 'USD') return value / usdtry;
  return null;
}

const sum = (xs) => xs.reduce((s, x) => s + (Number.isFinite(x) ? x : 0), 0);

/**
 * @param items  watchlist items
 * @param quoteOf (id) => Quote | null
 * @returns { rows, totals, warnings, incomplete }
 */
export function portfolioSummary(items, quoteOf, { base = 'TRY', usdtry = null, concentrationLimit = 25 } = {}) {
  const rows = items.filter((w) => w.position).map((w) => {
    const q = quoteOf(w.id);
    const currency = q?.currency || currencyOf(w.market);
    const { qty, avgCost } = w.position;
    const price = q?.price ?? null;
    const cost = qty * avgCost;
    const value = price !== null ? qty * price : null;
    const pnl = value !== null ? value - cost : null;
    const day = q?.change != null ? qty * q.change : null;
    const stopRisk = w.plan?.stop && price !== null ? qty * Math.max(0, price - w.plan.stop) : null;
    const toBase = (v) => convert(v, currency, base, usdtry);
    return {
      id: w.id, symbol: w.symbol, market: w.market, name: w.name, currency,
      qty, avgCost, price, cost, value, pnl,
      pnlPct: pnl !== null ? (pnl / cost) * 100 : null,
      day, dayPct: q?.changePct ?? null,
      stopRisk,
      costBase: toBase(cost), valueBase: toBase(value), pnlBase: toBase(pnl), dayBase: toBase(day),
      stopRiskBase: toBase(stopRisk),
    };
  });

  const totalValue = sum(rows.map((r) => r.valueBase));
  const totalCost = sum(rows.filter((r) => r.valueBase !== null).map((r) => r.costBase));
  const totalDay = sum(rows.map((r) => r.dayBase));
  rows.forEach((r) => { r.weight = totalValue > 0 && r.valueBase !== null ? (r.valueBase / totalValue) * 100 : null; });
  rows.sort((a, b) => (b.valueBase ?? -1) - (a.valueBase ?? -1));

  const totals = {
    base, value: totalValue, cost: totalCost,
    pnl: totalValue - totalCost,
    pnlPct: totalCost > 0 ? ((totalValue - totalCost) / totalCost) * 100 : null,
    day: totalDay,
    dayPct: totalValue - totalDay > 0 ? (totalDay / (totalValue - totalDay)) * 100 : null,
    stopRisk: sum(rows.map((r) => r.stopRiskBase)),
    byMarket: ['BIST', 'US'].map((m) => ({
      market: m,
      value: sum(rows.filter((r) => r.market === m).map((r) => r.valueBase)),
    })),
  };
  totals.stopRiskPct = totalValue > 0 ? (totals.stopRisk / totalValue) * 100 : null;

  const warnings = rows.filter((r) => r.weight > concentrationLimit)
    .map((r) => `${r.symbol} portföyün %${r.weight.toFixed(0)}'i (>%${concentrationLimit})`);
  const incomplete = rows.filter((r) => r.valueBase === null).map((r) => r.symbol);
  return { rows, totals, warnings, incomplete };
}

/** Total portfolio value excluding one id, expressed in `currency` (for What-If concentration). */
export function portfolioValueExcluding(items, quoteOf, excludeId, currency, usdtry) {
  const others = items.filter((w) => w.id !== excludeId);
  const { totals } = portfolioSummary(others, quoteOf, { base: currency, usdtry });
  return totals.value;
}
