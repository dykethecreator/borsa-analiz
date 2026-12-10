// Full-screen detail for one instrument: chart + cone, analysis, What-If, position, alerts,
import { helpLink } from './guideView.js';
// thesis note, news, management. Live sections redraw on data; input sections persist.
import {
  h, fmtPrice, fmtPct, fmtNum, fmtAge, fmtMoney, fmtDate, signClass, toast, parseNum, debounce,
} from './dom.js';
import { priceChart } from './chart.js';
import { analysisPanel } from './analysisView.js';
import { whatifPanel } from './whatifView.js';

const RANGES = [
  { key: 'intra', label: 'Gün içi' },
  { key: '3m', label: '3A', bars: 63, cone: 21 },
  { key: '6m', label: '6A', bars: 126, cone: 42 },
  { key: '1y', label: '1Y', bars: 252, cone: 63 },
  { key: '2y', label: '2Y', bars: 504, cone: 63 },
];

const view = { range: '1y', cone: true, overlays: true, mode: 'line' }; // remembered across opens

export function mountDetail(container, ctx, { id }) {
  const item = ctx.store.getItem(id);
  if (!item) {
    container.replaceChildren(h('div', { class: 'empty' }, h('p', {}, 'Bu hisse listede yok.'),
      h('button', { class: 'btn', type: 'button', onclick: () => ctx.go('#/') }, 'Listeye dön')));
    return {};
  }
  const inst = { symbol: item.symbol, market: item.market };
  let intraday = null;
  let destroyed = false;

  const header = h('div', { class: 'd-head' });
  const chartHost = h('div', { class: 'chart-host' });
  const chartControls = h('div', { class: 'chart-ctl' });
  const analysisHost = h('div', {});
  const positionOut = h('div', { class: 'pos-out' });
  const alertChips = h('div', { class: 'chips' });
  const newsHost = h('div', { class: 'news' }, h('p', { class: 'muted' }, 'Haberler yükleniyor…'));

  const snap = () => ctx.snapFor(id);
  const cur = () => snap()?.quote?.currency || (item.market === 'US' ? 'USD' : 'TRY');

  // ------------------------------------------------------------------ header
  function renderHeader() {
    const s = snap();
    const q = s?.quote;
    const it = ctx.store.getItem(id);
    header.replaceChildren(
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Geri', onclick: () => ctx.back() }, '←'),
      h('div', { class: 'd-title' },
        h('div', { class: 'sym' }, it.symbol, h('span', { class: 'mkt' }, it.market === 'US' ? 'ABD' : 'BIST')),
        h('div', { class: 'name' }, it.name || q?.name || '')),
      h('div', { class: 'px' },
        h('div', { class: 'px-price num' }, q ? fmtPrice(q.price, q.currency) : '—'),
        h('div', { class: `px-chg num ${signClass(q?.change)}` }, q?.changePct != null ? `${fmtNum(q.change)} (${fmtPct(q.changePct)})` : ''),
        h('div', { class: `d-src ${s?.stale ? 'warn' : ''}` },
          s?.fetchedAt ? `${s.stale ? '⚠ eski · ' : ''}${s.provider ?? ''} · ${fmtAge(Date.now() - s.fetchedAt)}` : 'veri yok')),
    );
  }

  // ------------------------------------------------------------------ chart
  function hlines(a) {
    const it = ctx.store.getItem(id);
    const out = [];
    const plan = whatif?.values() ?? it.plan;
    if (plan.stop) out.push({ price: plan.stop, kind: 'stop', label: 'Stop' });
    if (plan.entry && Math.abs(plan.entry / (snap()?.quote?.price ?? plan.entry) - 1) > 0.005) {
      out.push({ price: plan.entry, kind: 'entry', label: 'Giriş' }); // hide when ≈ current price
    }
    if (plan.target) out.push({ price: plan.target, kind: 'target', label: 'Hedef' });
    if (it.position) out.push({ price: it.position.avgCost, kind: 'cost', label: 'Maliyet' });
    if (view.overlays && a && !a.insufficient) {
      a.levels.supports.slice(0, 1).forEach((l) => out.push({ price: l.price, kind: 'support', label: 'D' }));
      a.levels.resistances.slice(0, 1).forEach((l) => out.push({ price: l.price, kind: 'resistance', label: 'R' }));
    }
    it.alerts.filter((x) => x.active).forEach((x) => out.push({ price: x.price, kind: 'alert', label: '🔔' }));
    return out;
  }

  function renderChart() {
    const width = Math.max(280, Math.min(720, chartHost.clientWidth || container.clientWidth - 24 || 340));
    const s = snap();
    const a = ctx.analysisFor(s);
    if (view.range === 'intra') {
      chartHost.replaceChildren(intraday?.candles?.length
        ? priceChart({ candles: intraday.candles, width, height: 240, intraday: true, mode: view.mode, hlines: hlines(null) })
        : h('p', { class: 'muted chart-msg' }, intraday === null ? 'Gün içi veri yükleniyor…' : 'Gün içi veri alınamadı (piyasa kapalı olabilir).'));
      return;
    }
    const candles = s?.series?.candles ?? [];
    const r = RANGES.find((x) => x.key === view.range);
    const start = Math.max(0, candles.length - r.bars);
    const vis = candles.slice(start);
    const slice = (arr) => arr?.slice(start);
    chartHost.replaceChildren(priceChart({
      candles: vis, width, height: 240, mode: view.mode,
      overlays: view.overlays && a && !a.insufficient
        ? { sma50: slice(a.series.sma50), bbUpper: slice(a.series.bbUpper), bbLower: slice(a.series.bbLower) } : {},
      cone: view.cone && a?.coneSeries?.length ? a.coneSeries.slice(0, r.cone) : [],
      hlines: hlines(a),
    }));
  }

  function renderChartControls() {
    const toggle = (key, label) => h('button', {
      type: 'button', class: `chip-btn ${view[key] ? 'on' : ''}`, 'aria-pressed': String(view[key]),
      onclick: () => { view[key] = !view[key]; renderChartControls(); renderChart(); },
    }, label);
    chartControls.replaceChildren(
      h('div', { class: 'seg seg-inline' }, RANGES.map((r) => h('button', {
        type: 'button', class: `seg-btn ${view.range === r.key ? 'on' : ''}`, 'aria-pressed': String(view.range === r.key),
        onclick: () => { view.range = r.key; renderChartControls(); renderChart(); if (r.key === 'intra') loadIntraday(); },
      }, r.label))),
      h('div', { class: 'chips' },
        toggle('cone', 'Koni'), toggle('overlays', 'SMA50 · BB · D/R'),
        h('button', {
          type: 'button', class: `chip-btn ${view.mode === 'candle' ? 'on' : ''}`,
          onclick: () => { view.mode = view.mode === 'candle' ? 'line' : 'candle'; renderChartControls(); renderChart(); },
        }, 'Mum')),
    );
  }

  async function loadIntraday() {
    intraday = null;
    renderChart();
    const res = await ctx.engine.getIntraday(inst).catch(() => null);
    if (destroyed) return;
    intraday = res ?? { candles: [] };
    if (view.range === 'intra') renderChart();
  }

  // ------------------------------------------------------------------ position
  const qtyIn = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'Adet' });
  const costIn = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'Ort. maliyet' });
  const fmtIn = (v) => (v == null ? '' : fmtNum(v, v >= 1000 ? 0 : 2).replace(/\./g, ''));
  qtyIn.value = fmtIn(item.position?.qty);
  costIn.value = fmtIn(item.position?.avgCost);
  const savePosition = debounce(() => {
    const qty = parseNum(qtyIn.value), avgCost = parseNum(costIn.value);
    ctx.store.updateItem(id, { position: qty > 0 && avgCost > 0 ? { qty, avgCost } : null });
    renderPosition();
    renderChart();
  }, 500);
  [qtyIn, costIn].forEach((el) => el.addEventListener('input', savePosition));

  function renderPosition() {
    const it = ctx.store.getItem(id);
    const q = snap()?.quote;
    if (!it.position) { positionOut.replaceChildren(h('p', { class: 'muted small' }, 'Pozisyonun varsa adet ve ortalama maliyet gir; Portföy sekmesinde toplanır.')); return; }
    const { qty, avgCost } = it.position;
    const cost = qty * avgCost;
    const value = q ? qty * q.price : null;
    const pnl = value !== null ? value - cost : null;
    const m = (v) => fmtMoney(v, cur());
    positionOut.replaceChildren(h('div', { class: 'metrics' },
      h('div', { class: 'metric' }, h('div', { class: 'metric-label' }, 'Maliyet'), h('div', { class: 'metric-value num' }, m(cost))),
      h('div', { class: 'metric' }, h('div', { class: 'metric-label' }, 'Değer'), h('div', { class: 'metric-value num' }, m(value))),
      h('div', { class: 'metric' }, h('div', { class: 'metric-label' }, 'K/Z'),
        h('div', { class: `metric-value num ${signClass(pnl)}` }, pnl !== null ? `${m(pnl)}` : '—'),
        h('div', { class: `metric-sub ${signClass(pnl)}` }, pnl !== null ? fmtPct((pnl / cost) * 100, 1) : '')),
    ));
  }

  // ------------------------------------------------------------------ alerts
  const dirSel = h('select', { 'aria-label': 'Alarm yönü' },
    h('option', { value: 'above' }, '≥ üstüne çıkarsa'), h('option', { value: 'below' }, '≤ altına inerse'));
  const alertPrice = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'Fiyat', 'aria-label': 'Alarm fiyatı' });
  function addAlert() {
    const price = parseNum(alertPrice.value);
    if (!ctx.store.addAlert(id, dirSel.value, price)) return toast('Geçerli bir fiyat gir', 'warn');
    alertPrice.value = '';
    toast(`${item.symbol} için alarm kuruldu`);
    const q = snap()?.quote;
    if (q) ctx.checkAlerts(id, q.price);
    renderAlerts();
    renderChart();
  }
  function renderAlerts() {
    const it = ctx.store.getItem(id);
    alertChips.replaceChildren(...(it.alerts.length ? it.alerts.map((a) => h('span', { class: `chip ${a.active ? '' : 'off'}` },
      `${a.dir === 'above' ? '≥' : '≤'} ${fmtNum(a.price)}${a.active ? '' : ` ✓ ${a.triggeredAt ? fmtDate(a.triggeredAt) : ''}`}`,
      h('button', { type: 'button', 'aria-label': 'Alarmı sil', onclick: () => { ctx.store.removeAlert(id, a.id); renderAlerts(); renderChart(); } }, '✕')))
      : [h('span', { class: 'muted small' }, 'Alarm yok')]));
  }

  // ------------------------------------------------------------------ thesis
  const thesis = h('textarea', { rows: 4, placeholder: 'Neden bu hisse? Hangi koşulda çıkarım? Katalizörler…', maxlength: 5000 });
  thesis.value = item.thesis || '';
  const saveThesis = debounce(() => ctx.store.updateItem(id, { thesis: thesis.value }), 600);
  thesis.addEventListener('input', saveThesis);

  // ------------------------------------------------------------------ news
  async function loadNews(force = false) {
    const res = await ctx.engine.getNews(inst, { force }).catch(() => ({ items: [], errors: [] }));
    if (destroyed) return;
    newsHost.replaceChildren(...(res.items.length ? res.items.map((n) => h('a', {
      class: 'news-item', href: n.url, target: '_blank', rel: 'noopener noreferrer',
    }, h('div', { class: 'news-title' }, n.title), h('div', { class: 'muted small' }, `${n.publisher}${n.time ? ` · ${fmtAge(Date.now() - n.time)}` : ''}`)))
      : [h('p', { class: 'muted small' }, res.errors?.length && !res.items.length && res.errors.every((e) => /anahtar|proxy|kapalı/.test(e.message))
        ? 'Haber kaynağı yok (Yahoo proxy veya Finnhub anahtarı gerekli).' : 'Bu hisse için güncel haber bulunamadı.')]));
  }

  // ------------------------------------------------------------------ what-if
  const whatif = whatifPanel(ctx, id, { onPlanChange: () => renderChart() });

  // ------------------------------------------------------------------ layout
  container.replaceChildren(h('div', { class: 'detail' },
    header,
    h('section', { class: 'panel chart-panel' }, chartControls, chartHost,
      h('div', { class: 'legend small muted' },
        h('span', { class: 'lg lg-cone' }), '1σ/2σ koni ', h('span', { class: 'lg lg-sma' }), 'SMA50 ',
        h('span', { class: 'lg lg-bb' }), 'Bollinger ', h('span', { class: 'lg lg-stop' }), 'Stop ', h('span', { class: 'lg lg-target' }), 'Hedef')),
    h('section', { class: 'panel' }, h('h3', { class: 'h-help' }, 'Analiz', helpLink(ctx, 'rejim')), analysisHost),
    whatif.el,
    h('section', { class: 'panel' }, h('h3', { class: 'h-help' }, 'Pozisyonum', helpLink(ctx, 'portfoy')),
      h('div', { class: 'wi-grid' }, h('label', { class: 'wf' }, h('span', {}, 'Adet'), qtyIn), h('label', { class: 'wf' }, h('span', {}, `Ort. maliyet (${cur()})`), costIn)),
      positionOut),
    h('section', { class: 'panel' }, h('h3', { class: 'h-help' }, 'Fiyat alarmları', helpLink(ctx, 'alarm')),
      h('div', { class: 'tool-row' }, dirSel, h('div', { class: 'grow' }, alertPrice), h('button', { class: 'btn small', type: 'button', onclick: addAlert }, 'Ekle')),
      alertChips,
      h('p', { class: 'muted small' }, 'Alarmlar uygulama açıkken/öne geldiğinde kontrol edilir.')),
    h('section', { class: 'panel' }, h('h3', {}, 'Yatırım tezi'), thesis),
    h('section', { class: 'panel' }, h('h3', {}, 'Haberler'), newsHost),
    h('section', { class: 'panel' }, h('div', { class: 'tool-row' },
      h('button', { class: 'btn small', type: 'button', onclick: () => ctx.refreshOne(ctx.store.getItem(id), true) }, '↻ Yenile'),
      h('button', { class: 'btn small', type: 'button', onclick: () => { ctx.store.moveInstrument(id, -1); toast('Listede yukarı taşındı'); } }, '↑ Yukarı'),
      h('button', { class: 'btn small', type: 'button', onclick: () => { ctx.store.moveInstrument(id, 1); toast('Listede aşağı taşındı'); } }, '↓ Aşağı'),
      h('span', { class: 'grow' }),
      h('button', {
        class: 'btn small danger', type: 'button',
        onclick: () => {
          if (!confirm(`${item.symbol} listeden çıkarılsın mı? Plan, pozisyon, not ve alarmları da silinir.`)) return;
          destroyed = true;
          ctx.store.removeInstrument(id);
          ctx.go('#/', { replace: true });
        },
      }, 'Listeden çıkar'))),
    h('p', { class: 'muted small disclaimer' }, 'Bu ekran analiz amaçlıdır; yatırım tavsiyesi değildir.'),
  ));

  function renderLive() {
    renderHeader();
    whatif.update(); // first, so the chart can draw its stop/target defaults
    renderChart();
    analysisHost.replaceChildren(analysisPanel(ctx.analysisFor(snap()), cur()) ?? h('p', { class: 'muted' }, 'Veri bekleniyor…'));
    renderPosition();
    renderAlerts();
  }

  renderChartControls();
  renderLive();
  if (view.range === 'intra') loadIntraday();
  loadNews();
  // Data older than a minute? refresh this one in the background.
  const s = snap();
  if (!s?.fetchedAt || Date.now() - s.fetchedAt > 60_000) ctx.refreshOne(item, false);

  const onResize = debounce(renderChart, 150);
  window.addEventListener('resize', onResize);

  return {
    onData(s2) { if (s2.id === id && !destroyed) renderLive(); },
    onTick() { if (!destroyed) renderHeader(); },
    destroy() {
      whatif.flush();
      savePosition.flush();
      saveThesis.flush();
      destroyed = true;
      window.removeEventListener('resize', onResize);
    },
  };
}
