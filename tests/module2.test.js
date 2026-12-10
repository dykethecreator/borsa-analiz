// Module 2 tests: JS analytics vs. the independent numpy reference (tools/reference_analytics.py)
// on real Yahoo candles, plus rule tests on synthetic data. Open tests/index.html?m=2.
import { sma, ema, rsi, macd, bollinger, atr, adx, volumeRatio, last } from '../js/analytics/indicators.js';
import {
  historicalVol, drawdown, band, probAbove, probTouch, normCdf, empiricalMove, quantile, percentileRank,
} from '../js/analytics/volatility.js';
import { swingPoints, clusterLevels, supportResistance } from '../js/analytics/levels.js';
import { classifyRegime } from '../js/analytics/regime.js';
import { pearson, correlationMatrix } from '../js/analytics/correlation.js';
import { positionPlan } from '../js/analytics/whatif.js';
import { analyze } from '../js/analytics/index.js';

export async function run(test, { eq, ok }) {
  const candlesById = await (await fetch('fixtures/candles.json', { cache: 'no-store' })).json();
  const ref = await (await fetch('fixtures/reference.json', { cache: 'no-store' })).json();

  const near = (a, b, label, rel = 1e-9) => {
    const tol = Math.max(1e-12, rel * Math.max(1, Math.abs(b)));
    if (!(Math.abs(a - b) <= tol)) throw new Error(`${label}: JS ${a} ≠ referans ${b}`);
  };

  for (const [id, cs] of Object.entries(candlesById)) {
    const R = ref[id];
    const c = cs.map((x) => x.c);
    await test(`${id}: göstergeler numpy referansıyla aynı (${R.bars} bar)`, () => {
      eq(cs.length, R.bars, 'bar sayısı');
      near(last(sma(c, 20)), R.sma20, 'SMA20');
      near(last(sma(c, 50)), R.sma50, 'SMA50');
      near(last(sma(c, 200)), R.sma200, 'SMA200');
      near(last(ema(c, 12)), R.ema12, 'EMA12');
      near(last(rsi(c, 14)), R.rsi14, 'RSI14');
      const m = macd(c);
      near(last(m.line), R.macd, 'MACD');
      near(last(m.signal), R.macdSignal, 'MACD sinyal');
      near(last(m.hist), R.macdHist, 'MACD histogram');
      const bb = bollinger(c);
      near(last(bb.upper), R.bbUpper, 'BB üst');
      near(last(bb.lower), R.bbLower, 'BB alt');
      near(last(bb.width), R.bbWidth, 'BB genişlik');
      near(last(atr(cs, 14)), R.atr14, 'ATR14');
      const d = adx(cs, 14);
      near(last(d.adx), R.adx14, 'ADX14');
      near(last(d.plusDI), R.plusDI, '+DI');
      near(last(d.minusDI), R.minusDI, '−DI');
    });

    await test(`${id}: oynaklık, koni, olasılık referansla aynı`, () => {
      near(historicalVol(c, 20), R.hv20, 'HV20');
      near(historicalVol(c, 60), R.hv60, 'HV60');
      near(drawdown(c.slice(-252)).max, R.maxDrawdown1y, 'Maks. düşüş');
      const p = c.at(-1);
      const b1 = band(p, R.hv60, 21, 1), b2 = band(p, R.hv60, 63, 2);
      near(b1[0], R.band1m1s[0], '1a 1σ alt'); near(b1[1], R.band1m1s[1], '1a 1σ üst');
      near(b2[0], R.band3m2s[0], '3a 2σ alt'); near(b2[1], R.band3m2s[1], '3a 2σ üst');
      near(probAbove(p, p * 1.1, R.hv60, 21), R.pAbove110_1m, 'P(>%10, 1a)', 1e-6); // erf approx ≤1.5e-7
      const emp = empiricalMove(c, p, 21);
      near(emp.p16, R.empirical1m_p16, 'Ampirik p16');
      near(emp.p84, R.empirical1m_p84, 'Ampirik p84');
    });

    await test(`${id}: analyze() tutarlı ve eksiksiz`, () => {
      const snap = { id, fetchedAt: 1, quote: { price: c.at(-1) }, series: { candles: cs } };
      const a = analyze(snap);
      ok(!a.insufficient);
      near(a.vol.hv60, R.hv60, 'analyze HV60');
      near(a.momentum.rsi, R.rsi14, 'analyze RSI');
      near(a.range52w.high, R.w52High, '52h yüksek');
      near(a.range52w.low, R.w52Low, '52h düşük');
      eq(a.cone.map((x) => x.key), ['1w', '1m', '3m']);
      eq(a.coneSeries.length, 63);
      ok(a.cone.every((x) => x.s2[0] < x.s1[0] && x.s1[0] < a.price && a.price < x.s1[1] && x.s1[1] < x.s2[1]), 'bantlar iç içe olmalı');
      ok(a.levels.supports.every((l) => l.price < a.price), 'destekler fiyatın altında');
      ok(a.levels.resistances.every((l) => l.price > a.price), 'dirençler fiyatın üstünde');
      ok(typeof a.regime.label === 'string' && a.regime.reasons.length > 0, 'rejim gerekçeli olmalı');
      ok(analyze(snap) === a, 'memo çalışmalı');
    });
  }

  await test('Korelasyon THYAO–ASELS (90 gün) referansla aynı', () => {
    const items = ['BIST:THYAO', 'BIST:ASELS'].map((id) => ({ id, market: 'BIST', candles: candlesById[id] }));
    const cm = correlationMatrix(items, 90);
    eq(cm.n[0][1], 90);
    near(cm.matrix[0][1], ref.corr_THYAO_ASELS_90, 'ρ');
  });

  // ------------------------------------------------------------- synthetic rule tests
  await test('pearson: ±1 ve sabit seri', () => {
    near(pearson([1, 2, 3, 4], [2, 4, 6, 8]), 1, 'ρ=1');
    near(pearson([1, 2, 3, 4], [8, 6, 4, 2]), -1, 'ρ=−1');
    eq(pearson([1, 1, 1], [1, 2, 3]), null);
  });

  await test('normCdf bilinen değerler', () => {
    near(normCdf(0), 0.5, 'Φ(0)', 1e-7);
    near(normCdf(1.959964), 0.975, 'Φ(1.96)', 1e-6);
    near(normCdf(-1), 0.158655254, 'Φ(−1)', 1e-6);
  });

  await test('probTouch ≈ 2 × kapanış olasılığı ve ≤ 1', () => {
    const pc = probAbove(100, 110, 0.3, 21);
    near(probTouch(100, 110, 0.3, 21), 2 * pc, 'dokunma');
    ok(probTouch(100, 100.01, 0.3, 21) <= 1);
  });

  await test('quantile / percentileRank', () => {
    eq(quantile([1, 2, 3, 4, 5], 0.5), 3);
    eq(quantile([1, 2, 3, 4], 0.5), 2.5);
    eq(percentileRank([1, 2, 3, 4], 3), 75);
    eq(percentileRank([null, 1], 1), 100);
  });

  await test('Göstergeler: kısa seride null, sabit seride RSI 50', () => {
    eq(last(rsi([1, 2, 3], 14)), null);
    eq(last(rsi(new Array(30).fill(5), 14)), 50);
    eq(last(rsi(Array.from({ length: 30 }, (_, i) => i + 1), 14)), 100);
    eq(volumeRatio([1, 1, 1, 6], 3).at(-1), 6);
  });

  await test('Destek/direnç: tekrarlanan dip ve tepe bulunur', () => {
    // Oscillate between ~90 and ~110 with exact repeated extremes.
    const cs = Array.from({ length: 120 }, (_, i) => {
      const x = 100 + 10 * Math.sin((i / 12) * Math.PI);
      return { t: i, o: x, h: x + 0.5, l: x - 0.5, c: x, v: 1 };
    });
    const pts = swingPoints(cs, 5);
    ok(pts.filter((p) => p.kind === 'high').length >= 4, 'tepe noktaları');
    const cl = clusterLevels(pts.filter((p) => p.kind === 'low'), 1);
    eq(cl.length, 1, 'diplerin tek kümede toplanması');
    const sr = supportResistance(cs, { price: 100, atr: 2 });
    ok(Math.abs(sr.supports[0].price - 89.5) < 0.2, `destek ~89.5, gelen ${sr.supports[0]?.price}`);
    ok(Math.abs(sr.resistances[0].price - 110.5) < 0.2, `direnç ~110.5, gelen ${sr.resistances[0]?.price}`);
  });

  await test('Rejim kuralları ve öncelik sırası', () => {
    const base = { price: 120, sma50: 110, sma200: 100, adx: 30, rsi: 55, hvPct: 50, bbwPct: 50, volRatio: 1, ddFrom52wHigh: -5 };
    eq(classifyRegime(base).key, 'uptrend');
    eq(classifyRegime({ ...base, price: 80, sma50: 90 }).key, 'downtrend');
    eq(classifyRegime({ ...base, adx: 15 }).key, 'meanrev');
    eq(classifyRegime({ ...base, bbwPct: 10 }).key, 'squeeze');
    eq(classifyRegime({ ...base, bbwPct: 10, volRatio: 2.5 }).key, 'breakout');
    eq(classifyRegime({ ...base, ddFrom52wHigh: -30, hvPct: 90, bbwPct: 10 }).key, 'drawdown', 'düşüş önce gelir');
    eq(classifyRegime({ ...base, adx: 22 }).key, 'transition');
    eq(classifyRegime({ ...base, rsi: 75 }).tags, ['aşırı alım']);
    eq(classifyRegime({}).key, 'transition', 'eksik veride çökmemeli');
  });

  await test('What-If: adet, risk, ödül, R:R, senaryolar', () => {
    const r = positionPlan({ amount: 10_000, entry: 100, stop: 90, target: 130, price: 100, sigma: 0.3, horizonDays: 21 });
    eq(r.errors, []);
    eq([r.shares, r.invested, r.cashLeft], [100, 10_000, 0]);
    eq([r.risk, r.reward, r.rr], [1000, 3000, 3]);
    eq(r.scenarios.map((s) => Math.round(s.pnl)), [2000, 500, -1500]);
    ok(r.pTargetClose > 0 && r.pTargetClose < r.pTargetTouch, 'dokunma ≥ kapanış');
    eq(r.warnings, []);
  });

  await test('What-If: komisyon, uyarılar ve hatalar', () => {
    const r = positionPlan({ amount: 10_000, entry: 100, stop: 95, target: 103, commissionPct: 0.2, portfolioValue: 10_000, maxDrawdown: -0.4 });
    eq(r.shares, 99, 'komisyon adedi düşürür');
    ok(r.rr < 1.5 && r.warnings.some((w) => /Risk\/ödül/.test(w)));
    ok(r.warnings.some((w) => /portföyün %50/.test(w)), 'yoğunlaşma uyarısı');
    ok(r.warnings.some((w) => /Stop olursa/.test(w)), 'portföy risk uyarısı');
    near(r.maxDrawdownLoss, -0.4 * 9900, 'maks. düşüş etkisi');
    eq(positionPlan({ amount: 100, entry: 100, stop: 110 }).errors, ['Stop, girişin altında olmalı']);
    eq(positionPlan({ amount: 50, entry: 100 }).errors, ['Tutar en az 1 hisseye yetmiyor']);
    eq(positionPlan({ amount: 0, entry: 100 }).errors, ['Yatırım tutarı gir']);
  });

  await test('analyze: kısa geçmişte "yetersiz" döner', () => {
    const cs = Array.from({ length: 10 }, (_, i) => ({ t: i, o: 1, h: 1, l: 1, c: 1, v: 1 }));
    eq(analyze({ id: 'x', fetchedAt: 1, series: { candles: cs } }), { insufficient: true, bars: 10 });
  });
}
