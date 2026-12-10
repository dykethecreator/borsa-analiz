// Persistent user state (watchlist, plans, positions, theses, alerts, settings) + JSON backup.
import { STORE_KEY, SCHEMA_VERSION, DEFAULT_SETTINGS } from './config.js';
import { parseInstrument, instrumentId } from './symbols.js';

const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

const num = (v) => {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const posNum = (v) => {
  const n = num(v);
  return n !== null && n > 0 ? n : null;
};

function emptyState() {
  return { schema: SCHEMA_VERSION, watchlist: [], settings: structuredClone(DEFAULT_SETTINGS) };
}

/** Coerce one (possibly hostile / hand-edited) watchlist item into a valid shape, or null. */
export function sanitizeItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const inst = parseInstrument(raw.symbol, raw.market);
  if (!inst) return null;
  const plan = raw.plan ?? {};
  const pos = raw.position;
  const position = pos && posNum(pos.qty) && posNum(pos.avgCost)
    ? { qty: posNum(pos.qty), avgCost: posNum(pos.avgCost) } : null;
  const alerts = Array.isArray(raw.alerts) ? raw.alerts
    .filter((a) => a && (a.dir === 'above' || a.dir === 'below') && posNum(a.price))
    .map((a) => ({
      id: typeof a.id === 'string' ? a.id : uid(),
      dir: a.dir,
      price: posNum(a.price),
      active: a.active !== false,
      triggeredAt: num(a.triggeredAt),
    })) : [];
  return {
    id: instrumentId(inst),
    ...inst,
    name: typeof raw.name === 'string' ? raw.name.slice(0, 120) : '',
    addedAt: num(raw.addedAt) ?? Date.now(),
    plan: {
      entry: posNum(plan.entry), stop: posNum(plan.stop),
      target: posNum(plan.target), amount: posNum(plan.amount),
    },
    position,
    thesis: typeof raw.thesis === 'string' ? raw.thesis.slice(0, 5000) : '',
    alerts,
  };
}

function sanitizeSettings(raw, keepKeysFrom) {
  const d = structuredClone(DEFAULT_SETTINGS);
  if (!raw || typeof raw !== 'object') return d;
  const known = new Set(d.providerOrder);
  const order = Array.isArray(raw.providerOrder) ? raw.providerOrder.filter((p) => known.has(p)) : [];
  d.providerOrder = [...new Set([...order, ...d.providerOrder])];
  if (typeof raw.yahooProxyUrl === 'string' && /^https?:\/\//i.test(raw.yahooProxyUrl.trim())) {
    d.yahooProxyUrl = raw.yahooProxyUrl.trim().replace(/\/+$/, '');
  }
  if (typeof raw.usePublicProxies === 'boolean') d.usePublicProxies = raw.usePublicProxies;
  if (raw.baseCurrency === 'USD' || raw.baseCurrency === 'TRY') d.baseCurrency = raw.baseCurrency;
  const fee = num(raw.commissionPct);
  if (fee !== null && fee >= 0 && fee <= 5) d.commissionPct = fee;
  for (const name of Object.keys(d.keys)) {
    const v = raw.keys?.[name] ?? keepKeysFrom?.keys?.[name];
    if (typeof v === 'string') d.keys[name] = v.trim().slice(0, 200);
  }
  return d;
}

function migrate(state) {
  // Future schema changes go here: if (state.schema === 1) { ...; state.schema = 2; }
  return state;
}

export class Store {
  #state;
  #listeners = new Set();

  constructor() {
    this.#state = this.#load();
  }

  #load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY));
      if (!raw) return emptyState();
      const s = migrate(raw);
      return {
        schema: SCHEMA_VERSION,
        watchlist: dedupe((s.watchlist ?? []).map(sanitizeItem).filter(Boolean)),
        settings: sanitizeSettings(s.settings),
      };
    } catch (err) {
      console.warn('Store: corrupt state, starting fresh', err);
      return emptyState();
    }
  }

  #commit() {
    localStorage.setItem(STORE_KEY, JSON.stringify(this.#state)); // user data: let quota errors surface
    this.#listeners.forEach((fn) => fn(this.#state));
  }

  subscribe(fn) {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }

  get watchlist() { return this.#state.watchlist; }
  get settings() { return this.#state.settings; }
  getItem(id) { return this.#state.watchlist.find((w) => w.id === id) ?? null; }

  /** Returns { item } on success or { error } ('invalid' | 'duplicate'). */
  addInstrument(input, market, name = '') {
    const inst = parseInstrument(input, market);
    if (!inst) return { error: 'invalid' };
    const id = instrumentId(inst);
    if (this.getItem(id)) return { error: 'duplicate' };
    const item = sanitizeItem({ ...inst, name, addedAt: Date.now() });
    this.#state.watchlist.push(item);
    this.#commit();
    return { item };
  }

  removeInstrument(id) {
    this.#state.watchlist = this.#state.watchlist.filter((w) => w.id !== id);
    this.#commit();
  }

  moveInstrument(id, delta) {
    const list = this.#state.watchlist;
    const i = list.findIndex((w) => w.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    this.#commit();
  }

  /** Shallow-merge a patch (name, plan, position, thesis) and re-sanitize. */
  updateItem(id, patch) {
    const i = this.#state.watchlist.findIndex((w) => w.id === id);
    if (i < 0) return null;
    const cur = this.#state.watchlist[i];
    const next = sanitizeItem({
      ...cur, ...patch,
      plan: { ...cur.plan, ...(patch.plan ?? {}) },
      symbol: cur.symbol, market: cur.market,
    });
    this.#state.watchlist[i] = next;
    this.#commit();
    return next;
  }

  addAlert(id, dir, price) {
    const item = this.getItem(id);
    if (!item || !posNum(price) || (dir !== 'above' && dir !== 'below')) return null;
    const alert = { id: uid(), dir, price: posNum(price), active: true, triggeredAt: null };
    item.alerts.push(alert);
    this.#commit();
    return alert;
  }

  removeAlert(id, alertId) {
    const item = this.getItem(id);
    if (!item) return;
    item.alerts = item.alerts.filter((a) => a.id !== alertId);
    this.#commit();
  }

  /** Checks active alerts against `price`; marks hits as triggered and returns them. */
  evaluateAlerts(id, price, now = Date.now()) {
    const item = this.getItem(id);
    if (!item || !Number.isFinite(price)) return [];
    const hits = item.alerts.filter((a) => a.active &&
      ((a.dir === 'above' && price >= a.price) || (a.dir === 'below' && price <= a.price)));
    if (!hits.length) return [];
    hits.forEach((a) => { a.active = false; a.triggeredAt = now; });
    this.#commit();
    return hits.map((a) => ({ ...a, symbol: item.symbol, market: item.market, current: price }));
  }

  updateSettings(patch) {
    this.#state.settings = sanitizeSettings({
      ...this.#state.settings, ...patch,
      keys: { ...this.#state.settings.keys, ...(patch.keys ?? {}) },
    });
    this.#commit();
  }

  /** Serializable backup. API keys are excluded unless explicitly requested. */
  exportBackup({ includeKeys = false } = {}) {
    const settings = structuredClone(this.#state.settings);
    if (!includeKeys) settings.keys = { twelvedata: '', alphavantage: '', finnhub: '' };
    return {
      app: 'borsa-pwa', schema: SCHEMA_VERSION, exportedAt: new Date().toISOString(),
      watchlist: structuredClone(this.#state.watchlist), settings,
    };
  }

  /**
   * Restore from a parsed backup object. mode: 'replace' | 'merge'.
   * Returns { imported, skipped }. Throws on a file that is not a backup at all.
   */
  importBackup(data, mode = 'merge') {
    if (!data || typeof data !== 'object' || !Array.isArray(data.watchlist)) {
      throw new Error('Geçerli bir yedek dosyası değil');
    }
    const items = data.watchlist.map(sanitizeItem);
    const valid = dedupe(items.filter(Boolean));
    const skipped = items.length - valid.length;
    if (mode === 'replace') {
      this.#state.watchlist = valid;
    } else {
      const byId = new Map(this.#state.watchlist.map((w) => [w.id, w]));
      valid.forEach((w) => byId.set(w.id, w));
      this.#state.watchlist = [...byId.values()];
    }
    if (data.settings) {
      // Never wipe existing keys with the blanks of a key-less backup.
      const incoming = structuredClone(data.settings);
      for (const [name, v] of Object.entries(incoming.keys ?? {})) {
        if (!v) delete incoming.keys[name];
      }
      this.#state.settings = sanitizeSettings(incoming, this.#state.settings);
    }
    this.#commit();
    return { imported: valid.length, skipped };
  }
}

function dedupe(items) {
  const seen = new Set();
  return items.filter((w) => !seen.has(w.id) && seen.add(w.id));
}
