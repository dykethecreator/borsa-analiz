// Interactive What-If / position sizing simulator for one instrument.
// Inputs persist to the item's plan (entry, stop, target, amount); results recompute live.
import { h, svgEl, fmtNum, fmtPct, fmtMoney, parseNum, debounce, signClass } from './dom.js';
import { positionPlan } from '../analytics/whatif.js';
import { band } from '../analytics/volatility.js';
import { portfolioValueExcluding } from '../portfolio.js';

const HORIZONS = [{ days: 5, label: '1 hafta' }, { days: 21, label: '1 ay' }, { days: 63, label: '3 ay' }];
const pctText = (p) => (p === null || p === undefined ? '—' : `%${fmtNum(p * 100, 0)}`);

/**
 * @param ctx app context ({ store, snapFor, analysisFor, fxRate })
 * @param id  instrument id
 * @param onPlanChange called (debounced) after the saved plan changed — e.g. to redraw chart lines
 */
export function whatifPanel(ctx, id, { onPlanChange } = {}) {
  const item0 = ctx.store.getItem(id);
  const currency = () => ctx.snapFor(id)?.quote?.currency || (item0.market === 'US' ? 'USD' : 'TRY');
  let horizon = 21;
  let scenarioTouched = false;
  let initialized = false;

  const field = (label, input, extra) => h('label', { class: 'wf' }, h('span', {}, label), input, extra ?? null);
  const numInput = (ph) => h('input', { type: 'text', inputmode: 'decimal', placeholder: ph, autocomplete: 'off' });

  const amountIn = numInput('örn. 10000');
  const entryIn = numInput('Giriş');
  const stopIn = numInput('Stop');
  const targetIn = numInput('Hedef');
  const feeIn = numInput('0');
  feeIn.value = String(ctx.store.settings.commissionPct ?? 0).replace('.', ',');
  const stopRange = h('input', { type: 'range', 'aria-label': 'Stop kaydırıcı' });
  const targetRange = h('input', { type: 'range', 'aria-label': 'Hedef kaydırıcı' });
  const sc = {
    bull: h('input', { type: 'range', min: '1', max: '1.8', step: '0.01', 'aria-label': 'Boğa çarpanı' }),
    base: h('input', { type: 'range', min: '0.8', max: '1.2', step: '0.01', 'aria-label': 'Baz çarpanı' }),
    bear: h('input', { type: 'range', min: '0.4', max: '1', step: '0.01', 'aria-label': 'Ayı çarpanı' }),
  };
  const scLbl = { bull: h('b', {}), base: h('b', {}), bear: h('b', {}) };
  const horizonSeg = h('div', { class: 'seg seg-inline', role: 'radiogroup', 'aria-label': 'Ufuk' });
  const ladder = h('div', { class: 'ladder' });
  const out = h('div', { class: 'wi-out' });

  const snapNow = () => ctx.snapFor(id);
  const analysisNow = () => ctx.analysisFor(snapNow());
  const priceNow = () => snapNow()?.quote?.price ?? null;

  function sigmaScenarios() {
    const a = analysisNow();
    const s = a?.vol?.sigma;
    if (!s) return { bull: 1.15, base: 1, bear: 0.85 };
    const m = Math.exp(s * Math.sqrt(horizon / 252));
    return { bull: +m.toFixed(2), base: 1, bear: +(1 / m).toFixed(2) };
  }

  function setScenarioInputs(v) {
    for (const k of Object.keys(sc)) sc[k].value = String(v[k]);
    updateScenarioLabels();
  }
  function updateScenarioLabels() {
    for (const k of Object.keys(sc)) {
      const m = Number(sc[k].value);
      scLbl[k].textContent = `×${fmtNum(m, 2)} (${fmtPct((m - 1) * 100, 0)})`;
    }
  }

  function syncRanges() {
    const p = priceNow();
    if (!p) return;
    const entry = parseNum(entryIn.value) ?? p;
    const step = String(+(p / 1000).toPrecision(2));
    Object.assign(stopRange, { min: String(+(Math.min(p, entry) * 0.6).toFixed(4)), max: String(+(entry * 0.998).toFixed(4)), step });
    Object.assign(targetRange, { min: String(+(entry * 1.002).toFixed(4)), max: String(+(Math.max(p, entry) * 1.8).toFixed(4)), step });
    const s = parseNum(stopIn.value), t = parseNum(targetIn.value);
    if (s !== null) stopRange.value = String(s);
    if (t !== null) targetRange.value = String(t);
  }

  function presets() {
    const a = analysisNow();
    const p = priceNow();
    const atr = a?.vol?.atr;
    const fmtIn = (v) => fmtNum(v, v >= 1000 ? 0 : 2).replace(/\./g, '');
    const chip = (label, fn) => h('button', { type: 'button', class: 'chip-btn', onclick: fn }, label);
    const setStop = (v) => { stopIn.value = fmtIn(v); changed(); };
    const setTarget = (v) => { targetIn.value = fmtIn(v); changed(); };
    const entry = () => parseNum(entryIn.value) ?? p;
    return {
      stop: h('div', { class: 'chips' },
        atr ? chip('2×ATR', () => setStop(entry() - 2 * atr)) : null,
        a?.levels?.supports?.[0] ? chip('Destek', () => setStop(a.levels.supports[0].price * 0.995)) : null,
        chip('−%8', () => setStop(entry() * 0.92))),
      target: h('div', { class: 'chips' },
        atr ? chip('3×ATR', () => setTarget(entry() + 3 * atr)) : null,
        a?.levels?.resistances?.[0] ? chip('Direnç', () => setTarget(a.levels.resistances[0].price)) : null,
        a?.cone?.[1] ? chip('1a 1σ üst', () => setTarget(a.cone[1].s1[1])) : null),
    };
  }

  const stopPresetHost = h('div', {});
  const targetPresetHost = h('div', {});

  function renderHorizon() {
    horizonSeg.replaceChildren(...HORIZONS.map((hz) => h('button', {
      type: 'button', class: `seg-btn ${hz.days === horizon ? 'on' : ''}`, 'aria-pressed': String(hz.days === horizon),
      onclick: () => {
        horizon = hz.days;
        if (!scenarioTouched) setScenarioInputs(sigmaScenarios());
        renderHorizon();
        compute();
      },
    }, hz.label)));
  }

  const save = debounce(() => {
    ctx.store.updateItem(id, {
      plan: {
        entry: parseNum(entryIn.value), stop: parseNum(stopIn.value),
        target: parseNum(targetIn.value), amount: parseNum(amountIn.value),
      },
    });
    const fee = parseNum(feeIn.value);
    if (fee !== null && fee !== ctx.store.settings.commissionPct) ctx.store.updateSettings({ commissionPct: fee });
    onPlanChange?.();
  }, 500);

  function changed() {
    syncRanges();
    compute();
    save();
  }

  [amountIn, entryIn, stopIn, targetIn, feeIn].forEach((el) => el.addEventListener('input', changed));
  stopRange.addEventListener('input', () => { stopIn.value = fmtNum(Number(stopRange.value), 2).replace(/\./g, ''); compute(); save(); });
  targetRange.addEventListener('input', () => { targetIn.value = fmtNum(Number(targetRange.value), 2).replace(/\./g, ''); compute(); save(); });
  Object.values(sc).forEach((r) => r.addEventListener('input', () => { scenarioTouched = true; updateScenarioLabels(); compute(); }));

  function compute() {
    const snap = snapNow();
    const a = analysisNow();
    const price = priceNow();
    const cur = currency();
    const others = portfolioValueExcluding(ctx.store.watchlist, (x) => ctx.snapFor(x)?.quote ?? null, id, cur, ctx.fxRate());
    const r = positionPlan({
      amount: parseNum(amountIn.value), entry: parseNum(entryIn.value),
      stop: parseNum(stopIn.value), target: parseNum(targetIn.value),
      price, sigma: a?.vol?.sigma, horizonDays: horizon,
      scenarios: { bull: Number(sc.bull.value), base: Number(sc.base.value), bear: Number(sc.bear.value) },
      portfolioValue: others, maxDrawdown: a?.vol?.maxDrawdown,
      commissionPct: parseNum(feeIn.value) ?? 0,
    });
    renderLadder(r, a, price);
    if (!snap?.quote) { out.replaceChildren(h('p', { class: 'muted' }, 'Fiyat verisi bekleniyor…')); return; }
    if (r.errors.length) { out.replaceChildren(h('ul', { class: 'wi-errors' }, r.errors.map((e) => h('li', {}, e)))); return; }

    const m = (v) => fmtMoney(v, cur);
    const cell = (label, value, cls = '', sub = null) => h('div', { class: 'metric' },
      h('div', { class: 'metric-label' }, label), h('div', { class: `metric-value num ${cls}` }, value),
      sub ? h('div', { class: 'metric-sub' }, sub) : null);
    const hzLabel = HORIZONS.find((x) => x.days === horizon)?.label;
    out.replaceChildren(
      h('div', { class: 'metrics' },
        cell('Adet', fmtNum(r.shares, 0), '', `kalan ${m(r.cashLeft)}`),
        cell('Yatırılan', m(r.invested), '', r.fees ? `komisyon ${m(r.fees)}` : null),
        cell('Portföy payı', others > 0 ? `%${fmtNum(r.concentrationPct, 0)}` : '—', r.concentrationPct > 25 && others > 0 ? 'warn' : '',
          others > 0 ? `diğerleri ${m(others)}` : 'başka pozisyon yok'),
        cell('Risk (stop)', r.risk !== undefined ? m(-r.risk) : '—', 'neg', r.riskPct !== undefined ? fmtPct(-r.riskPct, 1) : null),
        cell('Ödül (hedef)', r.reward !== undefined ? m(r.reward) : '—', 'pos', r.rewardPct !== undefined ? fmtPct(r.rewardPct, 1) : null),
        cell('Risk : Ödül', r.rr !== undefined ? `1 : ${fmtNum(r.rr, 2)}` : '—', r.rr >= 2 ? 'pos' : r.rr < 1.5 ? 'warn' : ''),
        cell(`Hedef (${hzLabel})`, pctText(r.pTargetClose), '', `dokunma ${pctText(r.pTargetTouch)}`),
        cell(`Stop (${hzLabel})`, pctText(r.pStopClose), '', `dokunma ${pctText(r.pStopTouch)}`),
        cell('1y maks. düşüş etkisi', r.maxDrawdownLoss !== undefined ? m(r.maxDrawdownLoss) : '—', 'neg')),
      h('table', { class: 'sc-table num' },
        h('thead', {}, h('tr', {}, h('th', {}, 'Senaryo'), h('th', {}, 'Çıkış'), h('th', {}, 'K/Z'), h('th', {}, '%'))),
        h('tbody', {}, r.scenarios.map((s) => h('tr', {},
          h('th', {}, { bull: 'Boğa', base: 'Baz', bear: 'Ayı' }[s.key]),
          h('td', {}, fmtNum(s.exit, s.exit >= 1000 ? 0 : 2)),
          h('td', { class: signClass(Math.round(s.pnl * 100)) }, m(s.pnl)),
          h('td', { class: signClass(Math.round(s.pnl * 100)) }, fmtPct(s.pnlPct, 1)))))),
      r.warnings.length ? h('ul', { class: 'wi-warn' }, r.warnings.map((w) => h('li', {}, w))) : null,
      h('p', { class: 'muted small' },
        'Olasılıklar sıfır sürüklenmeli lognormal modele (σ = HV60) dayanır; "dokunma" vade içinde seviyeye en az bir kez değme olasılığıdır. Komisyon dışında vergi/kayma dahil değildir.'),
    );
  }

  /** Horizontal price ladder: 2σ/1σ band for the horizon with stop, entry, price, target markers. */
  function renderLadder(r, a, price) {
    const sigma = a?.vol?.sigma;
    const entry = parseNum(entryIn.value), stop = parseNum(stopIn.value), target = parseNum(targetIn.value);
    if (!price) { ladder.replaceChildren(); return; }
    const [l2, u2] = sigma ? band(price, sigma, horizon, 2) : [price * 0.8, price * 1.2];
    const [l1, u1] = sigma ? band(price, sigma, horizon, 1) : [price * 0.9, price * 1.1];
    const vals = [l2, u2, price, entry, stop, target].filter((v) => Number.isFinite(v) && v > 0);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const W = 340, H = 54, pad = 14;
    const xv = (v) => pad + ((v - lo) / (hi - lo || 1)) * (W - 2 * pad);
    const marker = (v, cls, label, row) => (Number.isFinite(v) ? svgEl('g', { class: `lm ${cls}` },
      svgEl('line', { x1: xv(v), x2: xv(v), y1: 16, y2: 34 }),
      svgEl('text', { x: xv(v), y: row ? 48 : 11, 'text-anchor': 'middle' }, label)) : null);
    ladder.replaceChildren(svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'ladder-svg', role: 'img', 'aria-label': 'Fiyat merdiveni' },
      svgEl('rect', { x: xv(l2), y: 20, width: Math.max(1, xv(u2) - xv(l2)), height: 10, rx: 5, class: 'lb-2' }),
      svgEl('rect', { x: xv(l1), y: 20, width: Math.max(1, xv(u1) - xv(l1)), height: 10, rx: 5, class: 'lb-1' }),
      marker(stop, 'lm-stop', 'Stop', 0),
      marker(target, 'lm-target', 'Hedef', 0),
      ...(Number.isFinite(entry) && Math.abs(entry / price - 1) < 0.004
        ? [marker(price, 'lm-price', 'Giriş = şimdi', 1)]
        : [marker(entry, 'lm-entry', 'Giriş', 1), marker(price, 'lm-price', 'Şimdi', 1)])));
  }

  /** Called when market data changes. Fills defaults the first time a price is known. */
  function update() {
    const p = priceNow();
    if (p && !initialized) {
      initialized = true;
      const plan = ctx.store.getItem(id)?.plan ?? {};
      const a = analysisNow();
      const fmtIn = (v) => (v === null || v === undefined ? '' : fmtNum(v, v >= 1000 ? 0 : 2).replace(/\./g, ''));
      amountIn.value = fmtIn(plan.amount ?? (currency() === 'USD' ? 1000 : 10000));
      entryIn.value = fmtIn(plan.entry ?? p);
      const atr = a?.vol?.atr;
      const defStop = a?.levels?.supports?.[0] && a.levels.supports[0].price > p * 0.85
        ? a.levels.supports[0].price * 0.995 : atr ? p - 2 * atr : p * 0.92;
      const defTarget = a?.levels?.resistances?.[0]?.price ?? (atr ? p + 3 * atr : p * 1.12);
      stopIn.value = fmtIn(plan.stop ?? defStop);
      targetIn.value = fmtIn(plan.target ?? defTarget);
      setScenarioInputs(sigmaScenarios());
    } else if (!scenarioTouched) {
      setScenarioInputs(sigmaScenarios());
    }
    const pr = presets();
    stopPresetHost.replaceChildren(pr.stop);
    targetPresetHost.replaceChildren(pr.target);
    syncRanges();
    compute();
  }

  renderHorizon();
  const el = h('section', { class: 'panel', id: 'whatif' },
    h('h3', {}, 'What-If · pozisyon simülatörü'),
    h('div', { class: 'wi-grid' },
      field('Tutar', amountIn, h('small', { class: 'muted' }, currency())),
      field('Giriş fiyatı', entryIn, h('button', {
        type: 'button', class: 'chip-btn', onclick: () => { const p = priceNow(); if (p) { entryIn.value = fmtNum(p, 2).replace(/\./g, ''); changed(); } },
      }, 'Şimdiki'))),
    field('Stop', stopIn), stopRange, stopPresetHost,
    field('Hedef', targetIn), targetRange, targetPresetHost,
    h('div', { class: 'wi-row' }, h('span', { class: 'muted' }, 'Ufuk'), horizonSeg),
    ladder,
    h('details', { class: 'wi-adv' },
      h('summary', {}, 'Senaryo çarpanları ve komisyon'),
      ...['bull', 'base', 'bear'].map((k) => h('label', { class: 'wf' },
        h('span', {}, { bull: 'Boğa', base: 'Baz', bear: 'Ayı' }[k], ' ', scLbl[k]), sc[k])),
      h('div', { class: 'wi-row' },
        h('button', { type: 'button', class: 'chip-btn', onclick: () => { scenarioTouched = false; setScenarioInputs(sigmaScenarios()); compute(); } }, 'Oynaklığa göre sıfırla'),
        h('small', { class: 'muted' }, 'Boğa/ayı varsayılanı: seçili ufukta ±1σ')),
      field('Komisyon (% / işlem)', feeIn)),
    out,
  );
  update();
  return {
    el, update,
    flush: () => save.flush(),
    /** Current (possibly unsaved) inputs, for drawing on the chart. */
    values: () => ({ entry: parseNum(entryIn.value), stop: parseNum(stopIn.value), target: parseNum(targetIn.value) }),
  };
}
