// Portfolio tab: positions valued in a base currency, P/L, day change, allocation, risk to stops.
import { helpLink } from './guideView.js';
import { h, fmtMoney, fmtPct, fmtNum, fmtAge, signClass } from './dom.js';
import { portfolioSummary } from '../portfolio.js';

export function mountPortfolio(container, ctx) {
  function render() {
    const base = ctx.store.settings.baseCurrency;
    const fx = ctx.fx();
    const { rows, totals, warnings, incomplete } = portfolioSummary(
      ctx.store.watchlist, (id) => ctx.snapFor(id)?.quote ?? null, { base, usdtry: fx?.rate },
    );
    const m = (v, d) => fmtMoney(v, base, d);

    const baseSeg = h('div', { class: 'seg seg-inline', role: 'radiogroup', 'aria-label': 'Ana para birimi' },
      ['TRY', 'USD'].map((c) => h('button', {
        type: 'button', class: `seg-btn ${c === base ? 'on' : ''}`, 'aria-pressed': String(c === base),
        onclick: () => { ctx.store.updateSettings({ baseCurrency: c }); render(); },
      }, c)));

    if (!rows.length) {
      container.replaceChildren(h('div', { class: 'page' },
        h('div', { class: 'page-head' }, h('span', { class: 'muted small' }, 'Ana para birimi'), h('div', { class: 'tool-row' }, baseSeg, helpLink(ctx, 'portfoy'))),
        h('div', { class: 'empty' },
          h('p', {}, 'Henüz pozisyon yok.'),
          h('p', { class: 'muted' }, 'Listeden bir hisseye dokun, "Pozisyonum" bölümüne adet ve ortalama maliyet gir.'))));
      return;
    }

    const palette = ['#3b82f6', '#22c55e', '#f5a524', '#a855f7', '#ec4899', '#14b8a6', '#f97316', '#64748b'];
    const alloc = rows.filter((r) => r.weight > 0);

    container.replaceChildren(h('div', { class: 'page' },
      h('div', { class: 'page-head' }, h('span', { class: 'muted small' }, 'Ana para birimi'), h('div', { class: 'tool-row' }, baseSeg, helpLink(ctx, 'portfoy'))),

      h('section', { class: 'panel totals' },
        h('div', { class: 'tot-main num' }, m(totals.value, 0)),
        h('div', { class: `num ${signClass(totals.pnl)}` }, `${m(totals.pnl, 0)} (${fmtPct(totals.pnlPct, 1)}) toplam K/Z`),
        h('div', { class: `num small ${signClass(totals.day)}` }, `Bugün ${m(totals.day, 0)} (${fmtPct(totals.dayPct, 2)})`),
        h('div', { class: 'metrics' },
          h('div', { class: 'metric' }, h('div', { class: 'metric-label' }, 'Maliyet'), h('div', { class: 'metric-value num' }, m(totals.cost, 0))),
          h('div', { class: 'metric' }, h('div', { class: 'metric-label' }, 'Stoplara risk'),
            h('div', { class: 'metric-value num neg' }, totals.stopRisk ? m(-totals.stopRisk, 0) : '—'),
            h('div', { class: 'metric-sub' }, totals.stopRiskPct ? `portföyün %${fmtNum(totals.stopRiskPct, 1)}'i` : 'stop tanımlı değil')),
          h('div', { class: 'metric' }, h('div', { class: 'metric-label' }, 'BIST / ABD'),
            h('div', { class: 'metric-value num' }, totals.value > 0
              ? `%${fmtNum((totals.byMarket[0].value / totals.value) * 100, 0)} / %${fmtNum((totals.byMarket[1].value / totals.value) * 100, 0)}` : '—'))),
        h('div', { class: 'alloc', role: 'img', 'aria-label': 'Dağılım' },
          alloc.map((r, i) => h('span', { style: { width: `${r.weight}%`, background: palette[i % palette.length] }, title: `${r.symbol} %${fmtNum(r.weight, 1)}` }))),
        h('div', { class: 'alloc-legend small' }, alloc.map((r, i) => h('span', {},
          h('i', { style: { background: palette[i % palette.length] } }), `${r.symbol} %${fmtNum(r.weight, 0)}`))),
        warnings.length ? h('ul', { class: 'wi-warn' }, warnings.map((w) => h('li', {}, w))) : null,
        incomplete.length ? h('p', { class: 'warn small' }, `${incomplete.join(', ')}: fiyat veya kur eksik, toplama dahil edilmedi.`) : null,
        fx?.rate ? h('p', { class: 'muted small' }, `USD/TRY ${fmtNum(fx.rate, 4)}${fx.savedAt ? ` · ${fmtAge(Date.now() - fx.savedAt)}` : ''}${fx.stale ? ' (eski)' : ''}`) : null),

      h('ul', { class: 'pos-list' }, rows.map((r) => h('li', {},
        h('button', { type: 'button', class: 'pos-row', onclick: () => ctx.go(`#/s/${encodeURIComponent(r.id)}`) },
          h('div', { class: 'pos-id' },
            h('div', { class: 'sym' }, r.symbol, h('span', { class: 'mkt' }, r.market === 'US' ? 'ABD' : 'BIST')),
            h('div', { class: 'muted small num' }, `${fmtNum(r.qty, r.qty % 1 ? 2 : 0)} × ${fmtNum(r.avgCost)} ${r.currency}`)),
          h('div', { class: 'pos-val' },
            h('div', { class: 'num' }, r.valueBase !== null ? m(r.valueBase, 0) : '—'),
            h('div', { class: `num small ${signClass(r.pnl)}` }, r.pnl !== null ? `${fmtMoney(r.pnl, r.currency, 0)} · ${fmtPct(r.pnlPct, 1)}` : '—'),
            h('div', { class: `num small ${signClass(r.day)}` }, r.dayPct !== null ? `bugün ${fmtPct(r.dayPct, 2)}` : '')),
          h('div', { class: 'pos-w num' }, r.weight !== null ? `%${fmtNum(r.weight, 0)}` : '—'))))),
      h('p', { class: 'muted small disclaimer' }, 'Komisyon, vergi ve temettüler hesaba katılmaz.'),
    ));
  }
  render();
  return { onData: render, onTick: () => {} };
}
