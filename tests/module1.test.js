// Browser-run tests for Module 1. Open tests/index.html on the dev server.
// localStorage is snapshotted first and restored at the end, so the app's data survives.
import { Store, sanitizeItem } from '../js/storage.js';
import { cacheGet, cacheSet, cacheClear, evictOldest } from '../js/cache.js';
import { parseInstrument, yahooSymbol, instrumentId, isMarketOpen } from '../js/symbols.js';
import { cleanCandles, quoteFromCandles, mergeQuoteIntoSeries, parseDateString, dateKey, safeUrl } from '../js/providers/normalize.js';
import { ProviderLimiter, ProviderError } from '../js/net.js';
import { DataEngine } from '../js/dataEngine.js';

const results = [];
async function test(name, fn) {
  try { await fn(); results.push({ name, ok: true }); } catch (err) { results.push({ name, ok: false, err }); }
}
function eq(a, b, msg = '') {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  if (A !== B) throw new Error(`${msg} beklenen ${B}, gelen ${A}`);
}
function ok(v, msg = 'koşul sağlanmadı') { if (!v) throw new Error(msg); }
const close = (a, b, eps = 1e-9) => Math.abs(a - b) < eps;

const saved = Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]));
localStorage.clear();
const realFetch = window.fetch;

// ------------------------------------------------------------------ symbols
await test('parseInstrument: BIST/US/.IS/geçersiz', () => {
  eq(parseInstrument(' thyao ', 'BIST'), { symbol: 'THYAO', market: 'BIST' });
  eq(parseInstrument('asels.is', 'US'), { symbol: 'ASELS', market: 'BIST' });
  eq(parseInstrument('brk.b', 'US'), { symbol: 'BRK.B', market: 'US' });
  eq(parseInstrument('<script>', 'US'), null);
  eq(parseInstrument('', 'US'), null);
  eq(parseInstrument('BRK.B', 'BIST'), null, 'BIST sembolünde nokta olamaz');
});

await test('yahooSymbol eşlemesi', () => {
  eq(yahooSymbol({ symbol: 'THYAO', market: 'BIST' }), 'THYAO.IS');
  eq(yahooSymbol({ symbol: 'BRK.B', market: 'US' }), 'BRK-B');
  eq(instrumentId({ symbol: 'AAPL', market: 'US' }), 'US:AAPL');
});

await test('isMarketOpen: hafta sonu kapalı, seans içi açık', () => {
  ok(!isMarketOpen('BIST', new Date('2026-12-12T10:00:00Z')), 'Cumartesi kapalı olmalı');
  ok(isMarketOpen('BIST', new Date('2026-12-10T09:00:00Z')), 'Perşembe 12:00 TRT açık olmalı');
  ok(!isMarketOpen('BIST', new Date('2026-12-10T16:00:00Z')), '19:00 TRT kapalı olmalı');
  ok(isMarketOpen('US', new Date('2026-12-10T15:00:00Z')), '10:00 ET açık olmalı');
  ok(!isMarketOpen('US', new Date('2026-12-10T14:00:00Z')), '09:00 ET kapalı olmalı');
});

// ------------------------------------------------------------------ normalize
await test('cleanCandles: null satır atılır, OHLC tutarlı, sıralı, tekil', () => {
  const c = cleanCandles([
    { t: 3, o: 10, h: 9, l: 11, c: 10.5, v: 5 },
    { t: 1, o: null, h: null, l: null, c: null, v: null },
    { t: 2, o: 9, h: 10, l: 8, c: 9.5, v: -1 },
    { t: 2, o: 9, h: 10, l: 8, c: 9.5, v: 1 },
  ]);
  eq(c.map((x) => x.t), [2, 3]);
  eq(c[1].h, 10.5, 'h >= max(o,c)');
  eq(c[1].l, 10, 'l <= min(o,c)');
  eq(c[0].v, 0, 'negatif hacim 0');
});

await test('quoteFromCandles: değişim ve 52h', () => {
  const now = Date.now();
  const q = quoteFromCandles([{ t: now - 86400_000, o: 1, h: 2, l: 1, c: 100, v: 1 }, { t: now, o: 1, h: 110, l: 90, c: 105, v: 2 }], 'US');
  ok(close(q.change, 5) && close(q.changePct, 5), 'değişim %5 olmalı');
  eq([q.w52High, q.w52Low], [110, 1]);
  eq(q.currency, 'USD');
});

await test('mergeQuoteIntoSeries: aynı gün son mum güncellenir', () => {
  const t = Date.parse('2026-12-10T07:00:00Z');
  const s = { interval: '1d', candles: [{ t, o: 10, h: 11, l: 9, c: 10, v: 1 }] };
  const m = mergeQuoteIntoSeries(s, { price: 12, time: t + 3600_000 }, 'BIST');
  eq([m.candles[0].c, m.candles[0].h], [12, 12]);
  const other = mergeQuoteIntoSeries(s, { price: 12, time: t + 2 * 86400_000 }, 'BIST');
  eq(other.candles[0].c, 10, 'farklı günde dokunulmamalı');
});

await test('parseDateString: tarih her iki saat diliminde aynı gün', () => {
  const t = parseDateString('2026-12-09');
  eq([dateKey(t, 'BIST'), dateKey(t, 'US')], ['2026-12-09', '2026-12-09']);
  ok(Number.isNaN(parseDateString('dün')));
});

await test('safeUrl: yalnız http(s)', () => {
  eq(safeUrl('javascript:alert(1)'), null);
  eq(safeUrl('https://x.com/a'), 'https://x.com/a');
});

// ------------------------------------------------------------------ cache
await test('cache: TTL tazelik ve eski kayıt döner', () => {
  cacheSet('k', { a: 1 }, 1000, 1_000);
  eq(cacheGet('k', 1_500).fresh, true);
  const stale = cacheGet('k', 5_000);
  eq([stale.fresh, stale.value.a], [false, 1]);
});

await test('cache: tahliye yalnızca önbelleğe dokunur', () => {
  localStorage.setItem('bs:v1', '{"keep":true}');
  for (let i = 0; i < 10; i++) cacheSet(`e${i}`, i, 1000, i);
  evictOldest(0.5);
  ok(!cacheGet('e0') && cacheGet('e9'), 'en eskiler silinmeli');
  eq(localStorage.getItem('bs:v1'), '{"keep":true}');
  cacheClear();
  localStorage.removeItem('bs:v1');
});

// ------------------------------------------------------------------ store
await test('Store: ekle / tekrar / geçersiz / sırala / sil', () => {
  const s = new Store();
  ok(s.addInstrument('THYAO', 'BIST').item);
  eq(s.addInstrument('thyao.is', 'US').error, 'duplicate');
  eq(s.addInstrument('???', 'US').error, 'invalid');
  s.addInstrument('AAPL', 'US');
  s.moveInstrument('US:AAPL', -1);
  eq(s.watchlist.map((w) => w.id), ['US:AAPL', 'BIST:THYAO']);
  s.removeInstrument('US:AAPL');
  eq(new Store().watchlist.map((w) => w.id), ['BIST:THYAO'], 'kalıcı olmalı');
});

await test('Store: alarm tetiklenir, bir kez', () => {
  const s = new Store();
  s.addAlert('BIST:THYAO', 'above', 300);
  s.addAlert('BIST:THYAO', 'below', 200);
  const hits = s.evaluateAlerts('BIST:THYAO', 316);
  eq(hits.map((h) => [h.dir, h.price, h.current]), [['above', 300, 316]]);
  eq(s.evaluateAlerts('BIST:THYAO', 320).length, 0, 'tekrar tetiklenmemeli');
  eq(s.addAlert('BIST:THYAO', 'above', -5), null);
});

await test('Store: plan/pozisyon temizlenir', () => {
  const s = new Store();
  const it = s.updateItem('BIST:THYAO', { plan: { entry: '310', stop: 'abc' }, position: { qty: 10, avgCost: 0 }, thesis: 'Tez' });
  eq([it.plan.entry, it.plan.stop, it.position, it.thesis], [310, null, null, 'Tez']);
});

await test('Yedek: anahtarsız dışa aktar, birleştir, değiştir', () => {
  const s = new Store();
  s.updateSettings({ keys: { twelvedata: 'SECRET' }, yahooProxyUrl: 'https://p.example.workers.dev/' });
  const backup = JSON.parse(JSON.stringify(s.exportBackup()));
  eq(backup.settings.keys.twelvedata, '', 'anahtar varsayılan olarak dışarıda');
  eq(backup.settings.yahooProxyUrl, 'https://p.example.workers.dev', 'sondaki / kırpılır');
  eq(s.exportBackup({ includeKeys: true }).settings.keys.twelvedata, 'SECRET');

  backup.watchlist.push({ symbol: 'NVDA', market: 'US' }, { symbol: '!!', market: 'US' });
  s.removeInstrument('BIST:THYAO');
  s.addInstrument('ASELS', 'BIST');
  const r = s.importBackup(backup, 'merge');
  eq([r.imported, r.skipped], [2, 1]);
  eq(s.watchlist.map((w) => w.id).sort(), ['BIST:ASELS', 'BIST:THYAO', 'US:NVDA']);
  eq(s.settings.keys.twelvedata, 'SECRET', 'anahtarsız yedek mevcut anahtarı silmemeli');

  s.importBackup(backup, 'replace');
  eq(s.watchlist.map((w) => w.id).sort(), ['BIST:THYAO', 'US:NVDA']);
  let threw = false;
  try { s.importBackup({ foo: 1 }); } catch { threw = true; }
  ok(threw, 'geçersiz dosya reddedilmeli');
});

await test('sanitizeItem: kötü niyetli girdi', () => {
  eq(sanitizeItem({ symbol: 'AAPL', market: 'US', name: 'x'.repeat(500) }).name.length, 120);
  eq(sanitizeItem({ symbol: 'AAPL', market: 'US', alerts: [{ dir: 'sideways', price: 1 }] }).alerts, []);
  eq(sanitizeItem(null), null);
});

// ------------------------------------------------------------------ limiter
await test('ProviderLimiter: soğuma ve günlük kota', async () => {
  const l = new ProviderLimiter('alphavantage', { perMin: 100, perDay: 2 });
  await l.acquire(); await l.acquire();
  eq(l.blockedReason(), 'günlük kota doldu');
  const l2 = new ProviderLimiter('x', { perMin: 100 });
  l2.cooldown(5000);
  let err;
  try { await l2.acquire(); } catch (e) { err = e; }
  ok(err instanceof ProviderError && err.kind === 'rate');
  Object.keys(localStorage).filter((k) => k.startsWith('bq:')).forEach((k) => localStorage.removeItem(k));
});

// ------------------------------------------------------------------ engine with mocked network
function yahooChart(price) {
  const t0 = Math.floor(Date.now() / 1000) - 3 * 86400;
  return { chart: { error: null, result: [{
    meta: { currency: 'TRY', regularMarketPrice: price, regularMarketTime: t0 + 2 * 86400, fulldayChange: 1, longName: 'Test AŞ' },
    timestamp: [t0, t0 + 86400, t0 + 2 * 86400],
    indicators: { quote: [{ open: [9, 9, 10], high: [10, 10, 11], low: [8, 8, 9], close: [9, 9.5, price], volume: [1, 2, 3] }] },
  }] } };
}
const tdSeries = { meta: { currency: 'USD', exchange: 'NASDAQ' }, status: 'ok',
  values: [{ datetime: '2026-12-08', open: '1', high: '2', low: '1', close: '100', volume: '5' },
    { datetime: '2026-12-09', open: '1', high: '2', low: '1', close: '110', volume: '5' }] };

function mockFetch(routes) {
  const calls = [];
  window.fetch = async (url) => {
    calls.push(String(url));
    for (const [re, handler] of routes) {
      if (re.test(url)) {
        const r = handler(url);
        if (r instanceof Error) throw r;
        return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: r.headers });
      }
    }
    throw new TypeError('Failed to fetch');
  };
  return calls;
}

await test('Engine: Yahoo proxy başarılı → anlık görüntü + önbellek', async () => {
  localStorage.clear();
  const s = new Store();
  s.updateSettings({ yahooProxyUrl: 'https://p.test', usePublicProxies: false });
  s.addInstrument('THYAO', 'BIST');
  mockFetch([[/p\.test\/v8\/finance\/chart\/THYAO\.IS/, () => ({ body: yahooChart(12) })]]);
  const e = new DataEngine(s);
  const snap = await e.refresh(s.watchlist[0], { force: true });
  eq([snap.stale, snap.quote.price, snap.quote.prevClose, snap.series.candles.length, snap.provider],
    [false, 12, 11, 3, 'Yahoo (kendi proxy)']);
  ok(e.getCached('BIST:THYAO'), 'önbelleğe yazılmalı');
});

await test('Engine: Yahoo 429 → Twelve Data yedeği, Yahoo soğumaya girer', async () => {
  localStorage.clear();
  const s = new Store();
  s.updateSettings({ yahooProxyUrl: 'https://p.test', usePublicProxies: false, keys: { twelvedata: 'K' } });
  s.addInstrument('AAPL', 'US');
  const calls = mockFetch([
    [/p\.test/, () => ({ status: 429, body: {}, headers: { 'Retry-After': '30' } })],
    [/api\.twelvedata\.com\/time_series\?symbol=AAPL/, () => ({ body: tdSeries })],
  ]);
  const e = new DataEngine(s);
  const snap = await e.refresh(s.watchlist[0], { force: true });
  eq([snap.provider, snap.quote.price, snap.stale], ['Twelve Data', 110, false]);
  ok(snap.errors.some((x) => /limit/i.test(x.message)), 'Yahoo hatası kayıtlı olmalı');
  ok(/soğumada/.test(e.providerStatus().find((p) => p.name === 'yahoo').problem), 'Yahoo soğumada olmalı');
  calls.length = 0;
  await e.refresh(s.watchlist[0], { force: true });
  ok(!calls.some((u) => u.includes('p.test')), 'soğumadaki sağlayıcı atlanmalı');
});

await test('Engine: hepsi başarısız → önbellekteki veri stale:true ile döner', async () => {
  localStorage.clear();
  const s = new Store();
  s.updateSettings({ yahooProxyUrl: 'https://p.test', usePublicProxies: false });
  s.addInstrument('THYAO', 'BIST');
  mockFetch([[/p\.test/, () => ({ body: yahooChart(12) })]]);
  await new DataEngine(s).refresh(s.watchlist[0], { force: true });
  mockFetch([]); // offline
  const e = new DataEngine(s);
  const events = [];
  e.addEventListener('update', (ev) => events.push(ev.detail));
  const snap = await e.refresh(s.watchlist[0], { force: true });
  eq([snap.stale, snap.quote.price, events.length], [true, 12, 1]);
  ok(snap.errors.length > 0);
});

await test('Engine: Finnhub yalnız fiyat → önbellekteki seriyle birleşir', async () => {
  localStorage.clear();
  const s = new Store();
  s.updateSettings({ yahooProxyUrl: 'https://p.test', usePublicProxies: false, keys: { finnhub: 'F' },
    providerOrder: ['finnhub', 'yahoo'] });
  s.addInstrument('AAPL', 'US');
  mockFetch([[/p\.test/, () => ({ body: yahooChart(100) })]]);
  await new DataEngine(s).refresh(s.watchlist[0], { force: true });
  mockFetch([[/finnhub\.io\/api\/v1\/quote/, () => ({ body: { c: 120, pc: 100, h: 121, l: 99, t: Math.floor(Date.now() / 1000) } })]]);
  const snap = await new DataEngine(s).refresh(s.watchlist[0], { force: true });
  eq([snap.provider, snap.quote.price, snap.series.candles.length], ['Finnhub', 120, 3]);
});

await test('Engine: taze önbellek ağ isteği yapmaz (force yok)', async () => {
  const s = new Store();
  const calls = mockFetch([]);
  const snap = await new DataEngine(s).refresh(s.watchlist[0]);
  eq([calls.length, snap.stale], [0, false]);
});

await test('Engine: BIST için yalnız-ABD sağlayıcıları denenmez', async () => {
  localStorage.clear();
  const s = new Store();
  s.updateSettings({ usePublicProxies: false, keys: { alphavantage: 'A', finnhub: 'F' } });
  s.addInstrument('THYAO', 'BIST');
  const calls = mockFetch([]);
  const snap = await new DataEngine(s).refresh(s.watchlist[0], { force: true });
  eq([calls.length, snap.quote], [0, null]);
});

// ------------------------------------------------------------------ module 2 (analytics)
window.fetch = realFetch;
try {
  const m2 = await import('./module2.test.js');
  await m2.run(test, { eq, ok });
} catch (err) {
  results.push({ name: 'Modül 2 testleri yüklenemedi', ok: false, err });
}
try {
  const m3 = await import('./module3.test.js');
  await m3.run(test, { eq, ok });
} catch (err) {
  results.push({ name: 'Modül 3 testleri yüklenemedi', ok: false, err });
}

// ------------------------------------------------------------------ report
localStorage.clear();
for (const [k, v] of Object.entries(saved)) localStorage.setItem(k, v);

const failed = results.filter((r) => !r.ok);
document.getElementById('summary').textContent = `${results.length - failed.length}/${results.length} test geçti`;
document.getElementById('summary').className = failed.length ? 'fail' : 'pass';
document.getElementById('results').append(...results.map((r) => {
  const li = document.createElement('li');
  li.className = r.ok ? 'pass' : 'fail';
  li.textContent = `${r.ok ? '✔' : '✘'} ${r.name}`;
  if (!r.ok) {
    const pre = document.createElement('pre');
    pre.textContent = r.err?.stack || String(r.err);
    li.append(pre);
  }
  return li;
}));
window.__testResults = { total: results.length, failed: failed.map((f) => `${f.name}: ${f.err?.message}`) };
