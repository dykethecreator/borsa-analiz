// Finnhub — CORS-enabled, free key, 60 req/min. Free tier: US real-time quote + company news
// (no candles), so it is a quote-only fallback that the engine merges with cached history.
import { ProviderError } from '../net.js';
import { finalizeQuote, safeUrl, finite } from './normalize.js';

const BASE = 'https://finnhub.io/api/v1';
const ymd = (d) => d.toISOString().slice(0, 10);

export const finnhub = {
  name: 'finnhub',
  label: 'Finnhub',
  capabilities: { series: false, quote: true, intraday: false, news: true, fx: false, search: false },
  supports: (market) => market === 'US',
  configured: (s) => (s.keys.finnhub ? null : 'API anahtarı yok'),

  async fetchSnapshot(inst, ctx) {
    const json = await ctx.fetchJson(`${BASE}/quote?symbol=${encodeURIComponent(inst.symbol)}&token=${encodeURIComponent(ctx.settings.keys.finnhub)}`);
    if (!json || (finite(json.c) === 0 && finite(json.t) === 0)) throw new ProviderError('notfound', 'Sembol bulunamadı');
    const quote = finalizeQuote({
      price: json.c, prevClose: json.pc, dayHigh: json.h, dayLow: json.l, time: finite(json.t) * 1000,
    }, null, inst.market);
    return { quote, series: null }; // engine keeps cached series
  },

  async fetchNews(inst, ctx) {
    const to = new Date();
    const from = new Date(to.getTime() - 14 * 86400_000);
    const json = await ctx.fetchJson(`${BASE}/company-news?symbol=${encodeURIComponent(inst.symbol)}&from=${ymd(from)}&to=${ymd(to)}&token=${encodeURIComponent(ctx.settings.keys.finnhub)}`);
    if (!Array.isArray(json)) throw new ProviderError('parse', 'Haber yanıtı tanınmadı');
    return json.slice(0, 8).map((n) => ({
      title: String(n.headline ?? '').slice(0, 300),
      url: safeUrl(n.url),
      publisher: String(n.source ?? ''),
      time: finite(n.datetime) * 1000 || null,
    })).filter((n) => n.title && n.url);
  },
};
