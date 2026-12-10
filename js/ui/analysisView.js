// Compact rendering of Module 2 analytics inside watchlist cards and the summary strip.
// (Module 3 replaces the card panel with a full detail screen and charts.)
import { h, fmtNum, fmtPct } from './dom.js';
import { HIGH_CORRELATION } from '../analytics/correlation.js';

const pct = (v, d = 1) => (Number.isFinite(v) ? `%${fmtNum(v, d)}` : '—');

export function regimeChip(a) {
  if (!a || a.insufficient) return null;
  return h('span', { class: `regime regime-${a.regime.tone}`, title: a.regime.reasons.join(' · ') }, a.regime.label);
}

function metric(label, value, cls = '') {
  return h('div', { class: 'metric' }, h('div', { class: 'metric-label' }, label), h('div', { class: `metric-value num ${cls}` }, value));
}

function rsiClass(v) {
  return v >= 70 ? 'neg' : v <= 30 ? 'pos' : '';
}

/** Analysis block for an expanded card. */
export function analysisPanel(a, currency) {
  if (!a) return null;
  if (a.insufficient) {
    return h('div', { class: 'analysis muted' }, `Analiz için en az 30 günlük geçmiş gerekiyor (şu an ${a.bars}).`);
  }
  const money = (v) => fmtNum(v, v >= 1000 ? 0 : 2);
  const r = a.regime;
  return h('div', { class: 'analysis' },
    h('div', { class: 'regime-box' },
      h('div', { class: 'tool-row' }, h('span', { class: `regime regime-${r.tone}` }, r.label),
        r.tags.map((t) => h('span', { class: 'tag' }, t))),
      h('ul', { class: 'reasons' }, r.reasons.map((x) => h('li', {}, x)))),

    h('div', { class: 'metrics' },
      metric('HV60 (yıllık)', pct(a.vol.hv60 * 100, 0)),
      metric('HV yüzdelik', a.vol.hvPct != null ? fmtNum(a.vol.hvPct, 0) : '—', a.vol.hvPct >= 80 ? 'neg' : ''),
      metric('ATR(14)', `${money(a.vol.atr)} · ${pct(a.vol.atrPct)}`),
      metric('RSI(14)', fmtNum(a.momentum.rsi, 0), rsiClass(a.momentum.rsi)),
      metric('ADX(14)', fmtNum(a.trend.adx, 0)),
      metric('MACD hist.', fmtNum(a.momentum.macdHist, 2), a.momentum.macdHist >= 0 ? 'pos' : 'neg'),
      metric('SMA50 farkı', fmtPct(a.trend.distSma50Pct, 1), a.trend.distSma50Pct >= 0 ? 'pos' : 'neg'),
      metric('SMA200 farkı', fmtPct(a.trend.distSma200Pct, 1), a.trend.distSma200Pct >= 0 ? 'pos' : 'neg'),
      metric('52h zirveden', fmtPct(a.range52w.fromHighPct, 1), 'neg'),
      metric('1y maks. düşüş', fmtPct(a.vol.maxDrawdown * 100, 1), 'neg'),
      metric('Hacim / ort.', a.volume.ratio != null ? `${fmtNum(a.volume.ratio, 1)}×` : '—', a.volume.spike ? 'warn' : ''),
      metric('Bant genişliği yzd.', a.bands.widthPct != null ? fmtNum(a.bands.widthPct, 0) : '—')),

    h('table', { class: 'cone-table num' },
      h('caption', {}, `Beklenen kapanış aralığı (σ = HV60 ${pct(a.vol.sigma * 100, 0)}, sıfır sürüklenme). ≈ satırı: aynı sürelerde geçmişte gerçekleşen hareketler (ampirik).`),
      h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, '1σ (~%68)'), h('th', {}, '2σ (~%95)'))),
      h('tbody', {}, a.cone.map((c, i) => {
        const e = a.empirical[i];
        return h('tr', {},
          h('th', {}, c.label, h('small', {}, `±${fmtNum(c.movePct, 1)}%`)),
          h('td', {}, `${money(c.s1[0])} – ${money(c.s1[1])}`,
            h('small', {}, e?.p16 ? `≈ ${money(e.p16)} – ${money(e.p84)}` : '≈ —')),
          h('td', {}, `${money(c.s2[0])} – ${money(c.s2[1])}`,
            h('small', {}, e?.p2_5 ? `≈ ${money(e.p2_5)} – ${money(e.p97_5)}` : '≈ —')));
      }))),

    h('div', { class: 'levels' },
      levelList('Destek', a.levels.supports, money),
      levelList('Direnç', a.levels.resistances, money)),

    a.notes.length ? h('p', { class: 'muted small' }, a.notes.join(' ')) : null,
    h('p', { class: 'muted small' }, `Para birimi: ${currency}. İstatistiksel aralıklar geçmiş oynaklığa dayanır; gelecek garantisi değildir.`),
  );
}

function levelList(title, levels, money) {
  return h('div', {},
    h('div', { class: 'metric-label' }, title),
    levels.length
      ? levels.map((l) => h('div', { class: 'num' }, `${money(l.price)} `,
        h('small', { class: 'muted' }, `${fmtPct(l.distPct, 1)} · ${l.touches} temas`)))
      : h('div', { class: 'muted' }, '—'));
}

/** Banner line(s) for strongly co-moving pairs, or null. */
export function correlationNotice(cm, labelOf) {
  if (!cm) return null;
  const high = cm.pairs.filter((p) => Math.abs(p.rho) >= HIGH_CORRELATION);
  if (!high.length) return null;
  return h('div', { class: 'corr-notice' },
    h('b', {}, 'Birlikte hareket edenler (90 gün): '),
    high.slice(0, 4).map((p, i) => [i ? ', ' : '',
      `${labelOf(p.a)}–${labelOf(p.b)} ρ ${fmtNum(p.rho, 2)}`]),
    high.length > 4 ? ` +${high.length - 4}` : '',
    '. Çeşitlendirme sınırlı olabilir.');
}
