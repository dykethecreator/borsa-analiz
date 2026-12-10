// What-If / position sizing for a long position. Pure arithmetic + lognormal probabilities.
import { probAbove, probBelow, probTouch } from './volatility.js';

export const DEFAULT_SCENARIOS = { bull: 1.2, base: 1.05, bear: 0.85 };

/**
 * @param p {
 *   amount, entry, stop, target,          // planned investment and prices
 *   price, sigma, horizonDays = 21,       // current price, annualized σ (decimal), horizon
 *   scenarios = { bull, base, bear },     // price multipliers applied to entry
 *   portfolioValue = 0,                   // value of other holdings, same currency
 *   maxDrawdown = null,                   // historical max drawdown (negative decimal)
 *   commissionPct = 0, wholeShares = true
 * }
 * @returns { errors[], warnings[], shares, invested, ... } — errors non-empty means no result.
 */
export function positionPlan(p) {
  const errors = [];
  const { amount, entry, stop, target } = p;
  const pos = (v) => Number.isFinite(v) && v > 0;
  if (!pos(amount)) errors.push('Yatırım tutarı gir');
  if (!pos(entry)) errors.push('Giriş fiyatı gir');
  if (stop != null && pos(entry) && !(stop < entry)) errors.push('Stop, girişin altında olmalı');
  if (target != null && pos(entry) && !(target > entry)) errors.push('Hedef, girişin üstünde olmalı');
  if (errors.length) return { errors, warnings: [] };

  const commission = (p.commissionPct ?? 0) / 100;
  const rawShares = amount / (entry * (1 + commission));
  const shares = p.wholeShares === false ? rawShares : Math.floor(rawShares);
  if (shares <= 0) return { errors: ['Tutar en az 1 hisseye yetmiyor'], warnings: [] };
  const invested = shares * entry;
  const fees = invested * commission;
  const exitFee = (px) => shares * px * commission;

  const res = { errors: [], warnings: [], shares, invested, fees, cashLeft: amount - invested - fees };

  if (pos(stop)) {
    res.riskPerShare = entry - stop;
    res.risk = shares * (entry - stop) + fees + exitFee(stop);
    res.riskPct = (res.risk / invested) * 100;
  }
  if (pos(target)) {
    res.rewardPerShare = target - entry;
    res.reward = shares * (target - entry) - fees - exitFee(target);
    res.rewardPct = (res.reward / invested) * 100;
  }
  if (res.risk > 0 && res.reward !== undefined) res.rr = res.reward / res.risk;

  const sc = { ...DEFAULT_SCENARIOS, ...(p.scenarios ?? {}) };
  res.scenarios = Object.entries(sc).map(([key, mult]) => {
    const exit = entry * mult;
    const pnl = shares * (exit - entry) - fees - exitFee(exit);
    return { key, mult, exit, pnl, pnlPct: (pnl / invested) * 100 };
  });

  const { price, sigma } = p;
  const h = p.horizonDays ?? 21;
  if (pos(price) && pos(sigma)) {
    res.horizonDays = h;
    if (pos(target)) {
      res.pTargetClose = probAbove(price, target, sigma, h);
      res.pTargetTouch = probTouch(price, target, sigma, h);
    }
    if (pos(stop)) {
      res.pStopClose = probBelow(price, stop, sigma, h);
      res.pStopTouch = probTouch(price, stop, sigma, h);
    }
  }

  if (Number.isFinite(p.maxDrawdown)) {
    res.maxDrawdownLoss = invested * p.maxDrawdown; // negative number
  }

  const portfolio = Math.max(0, p.portfolioValue ?? 0);
  const total = portfolio + invested;
  res.concentrationPct = (invested / total) * 100;
  if (res.concentrationPct > 25 && portfolio > 0) {
    res.warnings.push(`Bu pozisyon portföyün %${res.concentrationPct.toFixed(0)}'i olur (>%25)`);
  }
  if (res.risk !== undefined && portfolio > 0) {
    res.riskOfPortfolioPct = (res.risk / total) * 100;
    if (res.riskOfPortfolioPct > 2) {
      res.warnings.push(`Stop olursa kayıp portföyün %${res.riskOfPortfolioPct.toFixed(1)}'i (>%2)`);
    }
  }
  if (res.rr !== undefined && res.rr < 1.5) res.warnings.push(`Risk/ödül oranı düşük (${res.rr.toFixed(2)} < 1,5)`);
  if (pos(price) && Math.abs(entry / price - 1) > 0.15) {
    res.warnings.push(`Giriş fiyatı güncel fiyattan %${(Math.abs(entry / price - 1) * 100).toFixed(0)} uzak`);
  }
  return res;
}
