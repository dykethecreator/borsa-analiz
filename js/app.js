// App shell: hash router (Android back button works), bottom tabs, live data wiring,
// alerts, add/search bar and lifecycle (refresh on every open and on return to foreground).
import { Store } from './storage.js';
import { DataEngine, PROVIDERS } from './dataEngine.js';
import { cacheGet } from './cache.js';
import { parseInstrument, instrumentId } from './symbols.js';
import { h, fmtNum, fmtTime, toast } from './ui/dom.js';
import { analyze } from './analytics/index.js';
import { mountList } from './ui/listView.js';
import { mountDetail } from './ui/detailView.js';
import { mountPortfolio } from './ui/portfolioView.js';
import { mountCorrelation } from './ui/correlationView.js';
import { mountSettings } from './ui/settingsView.js';

const store = new Store();
const engine = new DataEngine(store);

const $ = (id) => document.getElementById(id);
const els = {
  view: $('view'), status: $('status'), refresh: $('btn-refresh'), title: $('page-title'),
  form: $('add-form'), input: $('add-input'), suggestions: $('suggestions'), tabs: $('tabbar'),
};

const snaps = new Map();
let fx = null;
let lastRefreshAt = 0;
let refreshing = false;
let current = null;      // mounted view controller
let navDepth = 0;        // in-app history entries we pushed (for the back button)

// ====================================================================== context shared with views

function snapFor(id) {
  if (!snaps.has(id)) {
    const cached = engine.getCached(id);
    if (cached) snaps.set(id, { ...cached, stale: true });
  }
  return snaps.get(id) ?? null;
}

function analysisFor(snap) {
  if (!snap?.series?.candles?.length) return null;
  try {
    return analyze(snap);
  } catch (err) {
    console.error('analyze failed', snap.id, err);
    return null;
  }
}

const ctx = {
  store, engine, snapFor, analysisFor,
  fx: () => fx,
  fxRate: () => fx?.rate ?? null,
  go(hash, { replace = false } = {}) {
    if (replace) { history.replaceState(null, '', hash); route(); return; }
    if (location.hash === hash) { route(); return; }
    navDepth++;
    location.hash = hash;
  },
  back() {
    if (navDepth > 0) { navDepth--; history.back(); } else ctx.go('#/', { replace: true });
  },
  refreshOne, refreshAll, checkAlerts,
  resetSnaps() { snaps.clear(); },
};

// ====================================================================== router

const ROUTES = {
  list: { title: 'Borsa', mount: mountList, tab: 'list' },
  portfolio: { title: 'Portföy', mount: mountPortfolio, tab: 'portfolio' },
  corr: { title: 'Korelasyon', mount: mountCorrelation, tab: 'corr' },
  settings: { title: 'Ayarlar', mount: mountSettings, tab: 'settings' },
  detail: { title: '', mount: mountDetail, tab: 'list' },
};

function parseRoute() {
  const hash = location.hash || '#/';
  if (hash.startsWith('#/s/')) return { name: 'detail', params: { id: decodeURIComponent(hash.slice(4)) } };
  const name = hash.slice(2);
  return ROUTES[name] && name !== 'detail' ? { name, params: {} } : { name: 'list', params: {} };
}

function route() {
  const { name, params } = parseRoute();
  const r = ROUTES[name];
  current?.destroy?.();
  els.view.replaceChildren();
  document.body.dataset.route = name;
  els.title.textContent = name === 'detail' ? (params.id.split(':')[1] ?? '') : r.title;
  els.form.hidden = name !== 'list';
  els.suggestions.hidden = true;
  for (const btn of els.tabs.querySelectorAll('[data-tab]')) {
    const on = btn.dataset.tab === r.tab;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-current', on ? 'page' : 'false');
  }
  current = r.mount(els.view, ctx, params) ?? {};
  window.scrollTo(0, 0);
}

window.addEventListener('hashchange', () => {
  // A back/forward gesture pops our history; keep the depth counter non-negative.
  if (navDepth > 0 && !location.hash.startsWith('#/s/')) navDepth = Math.max(0, navDepth - 1);
  route();
});

els.tabs.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-tab]');
  if (!btn) return;
  const hash = btn.dataset.tab === 'list' ? '#/' : `#/${btn.dataset.tab}`;
  ctx.go(hash, { replace: true }); // tabs don't stack history; back from a tab exits the app
  navDepth = 0;
});

store.subscribe(() => current?.onStore?.());

// ====================================================================== data flow

engine.addEventListener('update', (e) => {
  const snap = e.detail;
  snaps.set(snap.id, snap);
  const item = store.getItem(snap.id);
  if (!item) return;
  if (!item.name && snap.quote?.name) store.updateItem(item.id, { name: snap.quote.name });
  if (snap.quote && !snap.stale) checkAlerts(item.id, snap.quote.price);
  current?.onData?.(snap);
});

engine.addEventListener('refresh-start', () => {
  refreshing = true;
  els.refresh.classList.add('spinning');
  setStatus('Güncelleniyor…');
});

engine.addEventListener('refresh-end', (e) => {
  refreshing = false;
  lastRefreshAt = Date.now();
  els.refresh.classList.remove('spinning');
  const { ok, stale, failed } = e.detail;
  if (e.detail.fx) fx = e.detail.fx;
  const total = ok + stale + failed;
  if (!total) setStatus('Liste boş');
  else if (!navigator.onLine) setStatus('Çevrimdışı · önbellekteki veri gösteriliyor', true);
  else {
    const parts = [`${fmtTime(Date.now())} güncellendi`, `${ok}/${total} canlı`];
    if (stale) parts.push(`${stale} eski`);
    if (failed) parts.push(`${failed} alınamadı`);
    setStatus(parts.join(' · '), stale + failed > 0);
  }
  current?.onTick?.();
});

function setStatus(text, warn = false) {
  els.status.textContent = text;
  els.status.classList.toggle('warn', warn);
}

async function refreshAll(force = false) {
  if (refreshing) return;
  await engine.refreshAll({ force });
}

async function refreshOne(item, force = false) {
  if (!item) return;
  setStatus(`${item.symbol} güncelleniyor…`);
  const snap = await engine.refresh(item, { force });
  setStatus(snap.stale ? `${item.symbol}: canlı veri alınamadı` : `${item.symbol} güncellendi ${fmtTime(Date.now())}`, snap.stale);
}

function checkAlerts(id, price) {
  for (const hit of store.evaluateAlerts(id, price)) {
    const msg = `🔔 ${hit.symbol} ${hit.dir === 'above' ? '≥' : '≤'} ${fmtNum(hit.price)} (şu an ${fmtNum(hit.current)})`;
    toast(msg, 'alert', 8000);
    navigator.vibrate?.([120, 60, 120]);
    if ('Notification' in window && Notification.permission === 'granted') {
      navigator.serviceWorker?.ready.then((reg) => reg.showNotification('Fiyat alarmı', { body: msg, tag: `${id}-${hit.id}` }))
        .catch(() => {});
    }
  }
}

// ====================================================================== add / search bar

let searchTimer;
let searchSeq = 0;

els.input.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = els.input.value.trim();
  if (q.length < 2) { els.suggestions.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    const seq = ++searchSeq;
    const results = await engine.search(q).catch(() => []);
    if (seq !== searchSeq) return;
    showSuggestions(results.slice(0, 8));
  }, 350);
});
els.input.addEventListener('blur', () => setTimeout(() => { els.suggestions.hidden = true; }, 200));

function showSuggestions(results) {
  if (!results.length) { els.suggestions.hidden = true; return; }
  els.suggestions.replaceChildren(...results.map((r) => h('li', {},
    h('button', { type: 'button', onclick: () => addInstrument(r.symbol, r.market, r.name) },
      h('b', {}, r.symbol), h('span', { class: 'mkt' }, r.market === 'US' ? 'ABD' : 'BIST'),
      h('span', { class: 'name' }, r.name)))));
  els.suggestions.hidden = false;
}

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  addInstrument(els.input.value, new FormData(els.form).get('market'));
});

function addInstrument(input, market, name = '') {
  const res = store.addInstrument(input, market, name);
  if (res.error === 'invalid') return toast('Geçersiz sembol', 'warn');
  if (res.error === 'duplicate') return toast('Bu hisse zaten listede', 'warn');
  clearTimeout(searchTimer);
  searchSeq++;
  els.input.value = '';
  els.suggestions.hidden = true;
  refreshOne(res.item, true);
}

els.refresh.addEventListener('click', () => refreshAll(true));

// ====================================================================== lifecycle

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && Date.now() - lastRefreshAt > 60_000) refreshAll();
});
window.addEventListener('online', () => refreshAll());
setInterval(() => { if (document.visibilityState === 'visible') current?.onTick?.(); }, 60_000);

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW kaydı başarısız', err));
}

window.__borsa = { store, engine, PROVIDERS, parseInstrument, instrumentId, ctx };

const cachedFx = cacheGet('fx:USDTRY');
if (cachedFx) fx = { rate: cachedFx.value, stale: !cachedFx.fresh, savedAt: cachedFx.savedAt };
route();                     // 1) instant paint from cache
refreshAll();                // 2) live refresh on every open (also USD/TRY)
