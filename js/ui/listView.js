// Watchlist tab: market summary, setup banner, correlation notice and one card per instrument.
import { h, sparkline, fmtPrice, fmtPct, fmtNum, fmtAge, signClass } from './dom.js';
import { isMarketOpen } from '../symbols.js';
import { correlationMatrix } from '../analytics/correlation.js';
import { regimeChip, correlationNotice } from './analysisView.js';

export function mountList(container, ctx) {
  const banner = h('div', { class: 'banner', hidden: true });
  const summary = h('section', { class: 'summary', hidden: true });
  const list = h('ul', { class: 'watchlist', 'aria-label': 'İzleme listesi' });
  const empty = h('div', { class: 'empty', hidden: true },
    h('p', {}, 'Listen boş.'),
    h('p', { class: 'muted' }, 'Aşağıdan bir hisse ekle: örn. ', h('b', {}, 'THYAO'), ' (BIST) veya ', h('b', {}, 'AAPL'), ' (ABD).'));
  container.replaceChildren(h('div', { class: 'page' }, banner, summary, list, empty));

  let corrCache = { key: '', value: null };
  function correlationFor(items) {
    const withData = items.map((w) => ({ id: w.id, market: w.market, snap: ctx.snapFor(w.id) }))
      .filter((x) => x.snap?.series?.candles?.length > 30);
    if (withData.length < 2) return null;
    const key = withData.map((x) => `${x.id}@${x.snap.fetchedAt}`).join('|');
    if (corrCache.key !== key) {
      corrCache = { key, value: correlationMatrix(withData.map((x) => ({ id: x.id, market: x.market, candles: x.snap.series.candles })), 90) };
    }
    return corrCache.value;
  }

  function card(item) {
    const snap = ctx.snapFor(item.id);
    const q = snap?.quote;
    const closes = snap?.series?.candles?.slice(-60).map((c) => c.c) ?? [];
    const up = closes.length > 1 ? closes.at(-1) >= closes[0] : (q?.change ?? 0) >= 0;
    const age = snap?.fetchedAt ? Date.now() - snap.fetchedAt : null;
    let meta;
    if (!snap) meta = h('span', {}, 'bekleniyor…');
    else if (!snap.quote) meta = h('span', { class: 'warn' }, '⚠ veri alınamadı');
    else if (snap.stale) meta = h('span', { class: 'warn' }, `⚠ eski veri · ${fmtAge(age)}`);
    else meta = h('span', {}, `${snap.provider} · ${fmtAge(age)}`);
    const pos = item.position && q ? ((q.price / item.position.avgCost) - 1) * 100 : null;

    return h('li', { class: `card ${snap?.stale && q ? 'stale' : ''}`, dataset: { id: item.id } },
      h('button', { class: 'card-main', type: 'button', onclick: () => ctx.go(`#/s/${encodeURIComponent(item.id)}`) },
        h('div', { class: 'card-id' },
          h('div', { class: 'sym' }, item.symbol, h('span', { class: 'mkt' }, item.market === 'US' ? 'ABD' : 'BIST'),
            item.alerts.some((a) => a.active) ? h('span', { class: 'alert-dot', title: 'Aktif alarm' }, '●') : null),
          h('div', { class: 'name' }, item.name || q?.name || ''),
          regimeChip(ctx.analysisFor(snap))),
        sparkline(closes, { up }),
        h('div', { class: 'px' },
          h('div', { class: 'px-price num' }, q ? fmtPrice(q.price, q.currency) : '—'),
          h('div', { class: `px-chg num ${signClass(q?.change)}` }, q?.changePct != null ? fmtPct(q.changePct) : snap ? '' : 'yükleniyor…'))),
      h('div', { class: 'card-meta' }, meta,
        pos !== null ? h('span', { class: signClass(pos) }, `pozisyon ${fmtPct(pos, 1)}`) : null,
        h('span', {}, isMarketOpen(item.market) ? 'piyasa açık' : 'piyasa kapalı')));
  }

  function renderSummary() {
    const items = ctx.store.watchlist;
    summary.hidden = !items.length;
    if (!items.length) return;
    const qs = items.map((w) => ctx.snapFor(w.id)?.quote).filter(Boolean);
    const fx = ctx.fx();
    const stat = (label, value, cls = '') => h('div', { class: 'stat' },
      h('div', { class: 'stat-label' }, label), h('div', { class: `stat-value num ${cls}` }, value));
    summary.replaceChildren(
      stat('Yükselen / Düşen', `${qs.filter((q) => q.change > 0).length} / ${qs.filter((q) => q.change < 0).length}`),
      stat('USD/TRY', fx?.rate ? fmtNum(fx.rate, 4) : '—', fx?.stale ? 'flat' : ''),
      h('div', { class: 'stat' }, h('div', { class: 'stat-label' }, 'Piyasalar'),
        ['BIST', 'US'].map((m) => h('div', { class: `stat-line ${isMarketOpen(m) ? 'pos' : 'flat'}` },
          `${m === 'US' ? 'ABD' : 'BIST'} ${isMarketOpen(m) ? 'açık' : 'kapalı'}`))),
      correlationNotice(correlationFor(items), (id) => id.split(':')[1]),
    );
  }

  function renderBanner() {
    const s = ctx.store.settings;
    banner.hidden = Boolean(s.yahooProxyUrl || s.keys.twelvedata) || ctx.store.watchlist.length === 0;
    if (banner.hidden) return;
    banner.replaceChildren(
      h('b', {}, 'Kurulum önerilir. '),
      'Şu an yalnızca halka açık proxy\'ler deneniyor ve bunlar sık sık çöküyor. Güvenilir veri için Ayarlar\'dan ' +
      'kendi ücretsiz Cloudflare proxy adresini ya da ücretsiz bir Twelve Data anahtarını gir.',
      h('div', {}, h('button', { class: 'btn small', type: 'button', onclick: () => ctx.go('#/settings') }, 'Ayarları aç')));
  }

  function renderAll() {
    const items = ctx.store.watchlist;
    empty.hidden = items.length > 0;
    list.replaceChildren(...items.map(card));
    renderSummary();
    renderBanner();
  }

  function onData(snap) {
    const li = list.querySelector(`li[data-id="${CSS.escape(snap.id)}"]`);
    const item = ctx.store.getItem(snap.id);
    if (li && item) li.replaceWith(card(item));
    else renderAll();
    renderSummary();
  }

  renderAll();
  return { onData, onTick: renderAll, onStore: renderAll };
}
