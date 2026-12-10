// DataEngine: stale-while-revalidate orchestration over the provider chain.
//
// Events (EventTarget):
//   'update'        detail: Snapshot             — a symbol got new (or stale-fallback) data
//   'refresh-start' detail: { total }
//   'refresh-end'   detail: { ok, stale, failed, fx }
import { TTL, NET } from './config.js';
import { cacheGet, cacheSet } from './cache.js';
import { fetchJson, ProviderLimiter, Gate } from './net.js';
import { instrumentId, isMarketOpen } from './symbols.js';
import { mergeQuoteIntoSeries } from './providers/normalize.js';
import { yahoo, yahooPublic } from './providers/yahoo.js';
import { twelvedata } from './providers/twelvedata.js';
import { alphavantage } from './providers/alphavantage.js';
import { finnhub } from './providers/finnhub.js';

export const PROVIDERS = { yahoo, twelvedata, alphavantage, finnhub, yahooPublic };

const SHORT_COOLDOWN_MS = 20_000; // after a network failure, skip that provider briefly
const AUTH_COOLDOWN_MS = 10 * 60_000;

export class DataEngine extends EventTarget {
  #store;
  #limiters = new Map();
  #gate = new Gate(NET.maxConcurrent);
  #inflight = new Map();

  constructor(store) {
    super();
    this.#store = store;
    for (const name of Object.keys(PROVIDERS)) this.#limiters.set(name, new ProviderLimiter(name));
  }

  get #ctx() {
    return { settings: this.#store.settings, fetchJson };
  }

  /** Providers usable for `capability` on `market`, in user order, plus why others were skipped. */
  chain(capability, market) {
    const usable = [];
    const skipped = [];
    for (const name of this.#store.settings.providerOrder) {
      const p = PROVIDERS[name];
      if (!p || !p.capabilities[capability] || !p.supports(market)) continue;
      const reason = p.configured(this.#store.settings) ?? this.#limiters.get(name).blockedReason();
      if (reason) skipped.push({ provider: p.label, message: reason });
      else usable.push(p);
    }
    return { usable, skipped };
  }

  /** Run `fn(provider)` across the chain until one succeeds. Returns { value, provider, errors }. */
  async #tryChain(capability, market, fn) {
    const { usable, skipped } = this.chain(capability, market);
    const errors = [...skipped];
    for (const p of usable) {
      const limiter = this.#limiters.get(p.name);
      try {
        await limiter.acquire();
        const value = await this.#gate.run(() => fn(p));
        return { value, provider: p, errors };
      } catch (err) {
        errors.push({ provider: p.label, message: err.message || String(err) });
        this.#penalize(limiter, err);
      }
    }
    return { value: null, provider: null, errors };
  }

  #penalize(limiter, err) {
    switch (err.kind) {
      case 'rate':
        if (err.retryAfterMs === Infinity) limiter.exhaustForToday();
        else limiter.cooldown(err.retryAfterMs ?? NET.defaultCooldownMs);
        break;
      case 'auth': limiter.cooldown(AUTH_COOLDOWN_MS); break;
      case 'network': case 'timeout': limiter.cooldown(SHORT_COOLDOWN_MS); break;
      default: break; // notfound / parse / empty: symbol-specific, don't punish the provider
    }
  }

  // ---------------------------------------------------------------- snapshots

  getCached(id) {
    const hit = cacheGet(`snap:${id}`);
    return hit ? { ...hit.value, ageMs: hit.ageMs } : null;
  }

  #isFresh(hit, market) {
    if (!hit) return false;
    if (hit.ageMs < TTL.minRefreshMs) return true;
    // Closed market: data saved after the session ended cannot change until the next open.
    return !isMarketOpen(market) && hit.value.savedWhileClosed && hit.ageMs < TTL.snapshotClosedMs;
  }

  /** Refresh one instrument. Dedupes concurrent calls for the same id. */
  refresh(inst, { force = false } = {}) {
    const id = instrumentId(inst);
    if (this.#inflight.has(id)) return this.#inflight.get(id);
    const p = this.#refresh(inst, id, force).finally(() => this.#inflight.delete(id));
    this.#inflight.set(id, p);
    return p;
  }

  async #refresh(inst, id, force) {
    const hit = cacheGet(`snap:${id}`);
    if (!force && this.#isFresh(hit, inst.market)) {
      const snap = { ...hit.value, stale: false, ageMs: hit.ageMs };
      this.dispatchEvent(new CustomEvent('update', { detail: snap }));
      return snap;
    }

    const { value, provider, errors } = await this.#tryChain('quote', inst.market,
      (p) => p.fetchSnapshot(inst, this.#ctx));

    let snap;
    if (value) {
      let series = value.series;
      if (!series && hit?.value?.series) series = mergeQuoteIntoSeries(hit.value.series, value.quote, inst.market);
      const open = isMarketOpen(inst.market);
      snap = {
        id, ...inst, quote: value.quote, series: series ?? null, provider: provider.label,
        fetchedAt: Date.now(), stale: false, errors, savedWhileClosed: !open,
      };
      cacheSet(`snap:${id}`, snap, open ? TTL.snapshotOpenMs : TTL.snapshotClosedMs);
      snap.ageMs = 0;
    } else if (hit) {
      snap = { ...hit.value, stale: true, errors, ageMs: hit.ageMs };
    } else {
      snap = { id, ...inst, quote: null, series: null, provider: null, fetchedAt: null, stale: true, errors, ageMs: null };
    }
    this.dispatchEvent(new CustomEvent('update', { detail: snap }));
    return snap;
  }

  /** Refresh the whole watchlist + FX rate. Emits progress events; never throws. */
  async refreshAll({ force = false } = {}) {
    const list = this.#store.watchlist;
    this.dispatchEvent(new CustomEvent('refresh-start', { detail: { total: list.length } }));
    const [snaps, fx] = await Promise.all([
      Promise.all(list.map((w) => this.refresh(w, { force }).catch(() => null))),
      this.getFx({ force }).catch(() => null),
    ]);
    const summary = {
      ok: snaps.filter((s) => s && !s.stale).length,
      stale: snaps.filter((s) => s?.stale && s.quote).length,
      failed: snaps.filter((s) => !s?.quote).length,
      fx,
    };
    this.dispatchEvent(new CustomEvent('refresh-end', { detail: summary }));
    return summary;
  }

  // ---------------------------------------------------------------- secondary data

  async getNews(inst, { force = false } = {}) {
    const key = `news:${instrumentId(inst)}`;
    const hit = cacheGet(key);
    if (!force && hit?.fresh) return { items: hit.value, stale: false, errors: [] };
    const { value, errors } = await this.#tryChain('news', inst.market, (p) => p.fetchNews(inst, this.#ctx));
    if (value) {
      cacheSet(key, value, TTL.newsMs);
      return { items: value, stale: false, errors };
    }
    return { items: hit?.value ?? [], stale: true, errors };
  }

  async getIntraday(inst) {
    const key = `intra:${instrumentId(inst)}`;
    const hit = cacheGet(key);
    if (hit?.fresh) return hit.value;
    const { value } = await this.#tryChain('intraday', inst.market, (p) => p.fetchIntraday(inst, this.#ctx));
    if (value?.candles?.length) cacheSet(key, value, TTL.minRefreshMs);
    return value ?? hit?.value ?? null;
  }

  /** USD/TRY rate: { rate, stale, savedAt } or null. */
  async getFx({ force = false } = {}) {
    const hit = cacheGet('fx:USDTRY');
    if (!force && hit?.fresh) return { rate: hit.value, stale: false, savedAt: hit.savedAt };
    const { value } = await this.#tryChain('fx', 'US', (p) => p.fetchFx(this.#ctx));
    if (value) {
      cacheSet('fx:USDTRY', value, TTL.fxMs);
      return { rate: value, stale: false, savedAt: Date.now() };
    }
    return hit ? { rate: hit.value, stale: true, savedAt: hit.savedAt } : null;
  }

  /** Symbol search. Twelve Data's search endpoint needs no key, so it is always a fallback. */
  async search(query) {
    const q = String(query ?? '').trim();
    if (q.length < 2) return [];
    const s = this.#store.settings;
    const candidates = [yahoo, yahooPublic, twelvedata].filter((p) => p === twelvedata || !p.configured(s));
    for (const p of candidates) {
      const limiter = this.#limiters.get(p.name);
      if (limiter.blockedReason()) continue;
      try {
        await limiter.acquire(2_000);
        const res = await p.search(q, this.#ctx);
        if (res.length) return res;
      } catch (err) {
        this.#penalize(limiter, err);
      }
    }
    return [];
  }

  /** For the settings screen. */
  providerStatus() {
    const s = this.#store.settings;
    return s.providerOrder.map((name) => {
      const p = PROVIDERS[name];
      const lim = this.#limiters.get(name);
      return {
        name, label: p.label,
        markets: ['BIST', 'US'].filter((m) => p.supports(m)),
        problem: p.configured(s) ?? lim.blockedReason(),
        usedToday: lim.perDay ? `${lim.usedToday()}/${lim.perDay}` : null,
      };
    });
  }
}
