// Module 3 tests: portfolio math, input parsing, chart scaling and rendering sanity.
import { convert, portfolioSummary, portfolioValueExcluding } from '../js/portfolio.js';
import { parseNum, debounce } from '../js/ui/dom.js';
import { niceTicks, yDomain, priceChart } from '../js/ui/chart.js';
import { coneSeries } from '../js/analytics/volatility.js';

export async function run(test, { eq, ok }) {
  const near = (a, b, label, eps = 1e-6) => { if (!(Math.abs(a - b) <= eps)) throw new Error(`${label}: ${a} ≠ ${b}`); };

  await test('convert: TRY↔USD ve eksik kur', () => {
    eq(convert(10, 'USD', 'TRY', 50), 500);
    eq(convert(500, 'TRY', 'USD', 50), 10);
    eq(convert(7, 'TRY', 'TRY', null), 7);
    eq(convert(10, 'USD', 'TRY', null), null);
    eq(convert(null, 'USD', 'USD', 1), null);
  });

  const items = [
    { id: 'BIST:THYAO', symbol: 'THYAO', market: 'BIST', position: { qty: 100, avgCost: 280 }, plan: { stop: 300 } },
    { id: 'US:NVDA', symbol: 'NVDA', market: 'US', position: { qty: 20, avgCost: 120 }, plan: {} },
    { id: 'BIST:ASELS', symbol: 'ASELS', market: 'BIST', position: null, plan: {} },
  ];
  const quotes = {
    'BIST:THYAO': { price: 316, currency: 'TRY', change: 6, changePct: 1.94 },
    'US:NVDA': { price: 130, currency: 'USD', change: -2, changePct: -1.5 },
  };

  await test('portfolioSummary: TRY tabanında değer, K/Z, ağırlık, stop riski', () => {
    const { rows, totals, warnings, incomplete } = portfolioSummary(items, (id) => quotes[id], { base: 'TRY', usdtry: 50 });
    eq(rows.length, 2, 'pozisyonsuz satır yok');
    eq(rows[0].symbol, 'NVDA', 'değere göre sıralı');
    near(totals.value, 100 * 316 + 20 * 130 * 50, 'toplam değer');
    near(totals.cost, 100 * 280 + 20 * 120 * 50, 'toplam maliyet');
    near(totals.pnl, 3600 + 10 * 20 * 50, 'toplam K/Z');
    near(totals.day, 600 - 40 * 50, 'günlük değişim');
    near(rows[0].weight + rows[1].weight, 100, 'ağırlık toplamı');
    near(totals.stopRisk, 100 * 16, 'stop riski');
    ok(warnings.some((w) => w.startsWith('NVDA')), 'yoğunlaşma uyarısı');
    eq(incomplete, []);
  });

  await test('portfolioSummary: USD tabanı ve kur yoksa eksik işaretlenir', () => {
    const usd = portfolioSummary(items, (id) => quotes[id], { base: 'USD', usdtry: 50 });
    near(usd.totals.value, 31600 / 50 + 2600, 'USD toplam');
    const noFx = portfolioSummary(items, (id) => quotes[id], { base: 'TRY', usdtry: null });
    eq(noFx.incomplete, ['NVDA']);
    near(noFx.totals.value, 31600, 'yalnız TRY toplanır');
  });

  await test('portfolioValueExcluding: kendi pozisyonu hariç, istenen para biriminde', () => {
    near(portfolioValueExcluding(items, (id) => quotes[id], 'US:NVDA', 'USD', 50), 31600 / 50, 'NVDA hariç USD');
    near(portfolioValueExcluding(items, (id) => quotes[id], 'BIST:THYAO', 'TRY', 50), 130000, 'THYAO hariç TRY');
  });

  await test('parseNum: Türkçe ondalık ve binlik', () => {
    eq(parseNum('280,5'), 280.5);
    eq(parseNum('1.234,56'), 1234.56);
    eq(parseNum('1234.56'), 1234.56);
    eq(parseNum(' 10 000 '), 10000);
    eq(parseNum(''), null);
    eq(parseNum('abc'), null);
  });

  await test('debounce.flush: yalnız bekleyen çağrıyı çalıştırır', () => {
    let calls = 0;
    const d = debounce(() => { calls++; }, 10_000);
    d.flush(); eq(calls, 0, 'bekleyen yokken çalışmamalı');
    d(); d(); d.flush(); eq(calls, 1, 'bir kez çalışmalı');
    d.flush(); eq(calls, 1, 'tekrar çalışmamalı');
  });

  await test('niceTicks: yuvarlak adımlar ve aralığı kapsar', () => {
    eq(niceTicks(0, 100, 4), [0, 20, 40, 60, 80, 100]);
    const t = niceTicks(242.2, 355.5, 4);
    ok(t.every((v, i) => i === 0 || Math.abs(v - t[i - 1] - (t[1] - t[0])) < 1e-9), 'eşit adım');
    ok(t[0] >= 242.2 && t.at(-1) <= 355.5, 'aralık içinde');
  });

  await test('yDomain: uzak seviye çizgileri atılır, yakınlar alana girer', () => {
    const candles = [{ l: 90, h: 110 }, { l: 95, h: 105 }];
    const { lo, hi, kept } = yDomain(candles, { hlines: [{ price: 120, kind: 'target' }, { price: 500, kind: 'alert' }] });
    eq(kept.map((k) => k.price), [120]);
    ok(lo < 90 && hi > 120, 'alan hedefi kapsamalı');
  });

  await test('priceChart: koni + bantlar + çizgiler, NaN koordinat yok', () => {
    const candles = Array.from({ length: 120 }, (_, i) => {
      const c = 100 + 10 * Math.sin(i / 9);
      return { t: Date.UTC(2026, 0, 1) + i * 86400_000, o: c - 0.5, h: c + 1, l: c - 1, c, v: 1000 };
    });
    const bb = candles.map((c, i) => (i < 19 ? null : c.c + 3));
    for (const mode of ['line', 'candle']) {
      const svg = priceChart({
        candles, width: 360, height: 240, mode,
        overlays: { sma50: candles.map((c, i) => (i < 49 ? null : c.c)), bbUpper: bb, bbLower: bb.map((v) => (v === null ? null : v - 6)) },
        cone: coneSeries(candles.at(-1).c, 0.3, 21),
        hlines: [{ price: 95, kind: 'stop', label: 'Stop' }, { price: 95.1, kind: 'support', label: 'D' }, { price: 112, kind: 'target', label: 'Hedef' }],
      });
      const html = svg.outerHTML;
      ok(!/NaN|undefined|Infinity/.test(html), `${mode}: geçersiz koordinat`);
      eq(svg.querySelectorAll('.cone-1, .cone-2').length, 2, `${mode}: koni`);
      eq(svg.querySelectorAll('.hl-support').length, 0, `${mode}: stopla çakışan destek çizgisi atılmalı`);
      eq(svg.querySelectorAll('.hl').length, 2, `${mode}: stop + hedef`);
      if (mode === 'candle') eq(svg.querySelectorAll('rect.cdl-up, rect.cdl-down').length, 120);
    }
    ok(priceChart({ candles: [] }).textContent.includes('Grafik verisi yok'));
  });
}
