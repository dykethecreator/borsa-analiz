// Correlation tab: heatmap of daily-return correlations across the watchlist.
import { helpLink } from './guideView.js';
import { h, fmtNum } from './dom.js';
import { correlationMatrix, HIGH_CORRELATION } from '../analytics/correlation.js';

const WINDOWS = [{ days: 90, label: '90 gün' }, { days: 252, label: '1 yıl' }];
let windowDays = 90;

function cellStyle(rho) {
  if (rho === null) return {};
  const a = Math.min(1, Math.abs(rho));
  const color = rho >= 0 ? '245, 165, 36' : '59, 130, 246'; // positive = concentration (amber), negative = hedge (blue)
  return { background: `rgba(${color}, ${(0.12 + 0.75 * a).toFixed(2)})` };
}

export function mountCorrelation(container, ctx) {
  let cacheKey = '';
  let cm = null;

  function compute() {
    const items = ctx.store.watchlist
      .map((w) => ({ id: w.id, market: w.market, candles: ctx.snapFor(w.id)?.series?.candles ?? [] }))
      .filter((x) => x.candles.length > 30);
    const key = `${windowDays}|${items.map((x) => `${x.id}:${x.candles.length}:${x.candles.at(-1).c}`).join('|')}`;
    if (key !== cacheKey) { cacheKey = key; cm = items.length >= 2 ? correlationMatrix(items, windowDays) : null; }
    return cm;
  }

  function render() {
    const m = compute();
    const seg = h('div', { class: 'seg seg-inline' }, WINDOWS.map((w) => h('button', {
      type: 'button', class: `seg-btn ${w.days === windowDays ? 'on' : ''}`, 'aria-pressed': String(w.days === windowDays),
      onclick: () => { windowDays = w.days; render(); },
    }, w.label)));
    const head = h('div', { class: 'page-head' }, h('span', { class: 'muted small' }, 'Pencere'), h('div', { class: 'tool-row' }, seg, helpLink(ctx, 'korelasyon')));
    if (!m) {
      container.replaceChildren(h('div', { class: 'page' }, head,
        h('div', { class: 'empty' }, h('p', {}, 'En az iki hissenin geçmiş verisi gerekiyor.'))));
      return;
    }
    const label = (id) => id.split(':')[1];
    const k = m.ids.length;
    const grid = h('div', { class: 'heat', style: { gridTemplateColumns: `auto repeat(${k}, minmax(34px, 1fr))` } },
      h('div', {}),
      m.ids.map((id) => h('div', { class: 'heat-h' }, label(id))),
      m.ids.map((rowId, i) => [
        h('div', { class: 'heat-h heat-row' }, label(rowId)),
        m.ids.map((colId, j) => {
          const rho = m.matrix[i][j];
          return h('div', {
            class: `heat-c num ${i === j ? 'diag' : ''}`, style: i === j ? {} : cellStyle(rho),
            title: i === j ? '' : `${label(rowId)}–${label(colId)}: ρ ${rho === null ? '—' : fmtNum(rho, 2)} (${m.n[i][j]} gün)`,
          }, i === j ? '—' : rho === null ? '·' : fmtNum(rho, 2).replace('0,', ','));
        }),
      ]));

    const high = m.pairs.filter((p) => Math.abs(p.rho) >= HIGH_CORRELATION);
    const hedges = m.pairs.filter((p) => p.rho <= -0.3);
    container.replaceChildren(h('div', { class: 'page' }, head,
      h('section', { class: 'panel' }, h('div', { class: 'heat-wrap' }, grid),
        h('p', { class: 'muted small' }, 'Günlük log getirilerin Pearson korelasyonu, iki hissenin de işlem gördüğü günlerde. Turuncu: birlikte hareket (yoğunlaşma riski), mavi: ters hareket.')),
      h('section', { class: 'panel' }, h('h3', {}, `Yüksek korelasyon (≥ ${fmtNum(HIGH_CORRELATION, 1)})`),
        high.length ? h('ul', { class: 'pair-list' }, high.map((p) => h('li', {},
          h('b', {}, `${label(p.a)} – ${label(p.b)}`), h('span', { class: 'num' }, ` ρ ${fmtNum(p.rho, 2)}`),
          h('span', { class: 'muted small' }, ` · ${p.n} gün${p.crossMarket ? ' · BIST–ABD (saat farkı ρ\'yu düşük gösterebilir)' : ''}`))))
          : h('p', { class: 'muted' }, 'Yok, listen bu pencerede iyi çeşitlenmiş görünüyor.'),
        hedges.length ? h('p', { class: 'small' }, 'Ters hareket edenler: ', hedges.slice(0, 3).map((p, i) => `${i ? ', ' : ''}${label(p.a)}–${label(p.b)} ρ ${fmtNum(p.rho, 2)}`)) : null),
    ));
  }
  render();
  return { onData: render, onTick: () => {} };
}
