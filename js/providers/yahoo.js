// Yahoo Finance (chart v8 + search v1). Yahoo sends no CORS headers, so every request goes
// through a proxy: either the user's own Cloudflare Worker (worker/yahoo-proxy.js) or, as a
// last resort, public CORS proxies.
import { HISTORY, PUBLIC_PROXIES } from '../config.js';
import { ProviderError } from '../net.js';
import { yahooSymbol } from '../symbols.js';
import { cleanCandles, finalizeQuote, mergeQuoteIntoSeries, safeUrl, finite } from './normalize.js';

const YAHOO_ORIGIN = 'https://query1.finance.yahoo.com';

function parseChart(json, market) {
  const err = json?.chart?.error;
  if (err) {
    throw new ProviderError(/not found|delisted/i.test(`${err.code} ${err.description}`) ? 'notfound' : 'http',
      err.description || 'Yahoo hatası');
  }
  const r = json?.chart?.result?.[0];
  if (!r) throw new ProviderError('parse', 'Yahoo yanıtı tanınmadı');
  const m = r.meta ?? {};
  const ts = r.timestamp ?? [];
  const q = r.indicators?.quote?.[0] ?? {};
  const candles = cleanCandles(ts.map((t, i) => ({
    t: t * 1000, o: q.open?.[i], h: q.high?.[i], l: q.low?.[i], c: q.close?.[i], v: q.volume?.[i],
  })));
  return { meta: m, candles };
}

function quoteFromMeta(m, candles, market) {
  const price = finite(m.regularMarketPrice) || candles.at(-1)?.c;
  let prevClose = finite(m.previousClose);
  if (!(prevClose > 0) && Number.isFinite(finite(m.fulldayChange))) prevClose = price - finite(m.fulldayChange);
  if (!(prevClose > 0) && Number.isFinite(finite(m.regularMarketChangePercent))) {
    prevClose = price / (1 + finite(m.regularMarketChangePercent) / 100);
  }
  if (!(prevClose > 0) && candles.length > 1) {
    // Last candle is today's bar when its time is at/after the last trade's session start.
    const lastIsToday = candles.at(-1).t >= (finite(m.regularMarketTime) * 1000) - 24 * 3600_000;
    prevClose = lastIsToday ? candles.at(-2).c : candles.at(-1).c;
  }
  return finalizeQuote({
    price, prevClose,
    dayHigh: m.regularMarketDayHigh, dayLow: m.regularMarketDayLow, volume: m.regularMarketVolume,
    currency: m.currency, name: m.longName || m.shortName, exchange: m.fullExchangeName || m.exchangeName,
    time: finite(m.regularMarketTime) * 1000, w52High: m.fiftyTwoWeekHigh, w52Low: m.fiftyTwoWeekLow,
  }, candles, market);
}

/**
 * @param {string} name provider id
 * @param {(settings) => (path: string) => string[]} urlBuilder candidate URLs for a Yahoo path
 * @param {(settings) => string|null} configured null when usable, otherwise a reason
 */
function makeYahoo(name, label, urlBuilder, configured, fetchOpts = {}) {
  async function get(path, ctx) {
    const urls = urlBuilder(ctx.settings)(path);
    let lastErr;
    for (const url of urls) {
      try {
        return await ctx.fetchJson(url, fetchOpts);
      } catch (err) {
        lastErr = err;
        if (err.kind === 'notfound') {
          // A proxy that returns 404 for a real Yahoo 404 still carries Yahoo's JSON body;
          // treat it as "symbol not found" rather than trying another proxy.
          throw err;
        }
      }
    }
    throw lastErr ?? new ProviderError('network', 'Proxy yok');
  }

  return {
    name,
    label,
    capabilities: { series: true, quote: true, intraday: true, news: true, fx: true, search: true },
    supports: () => true,
    configured,

    async fetchSnapshot(inst, ctx) {
      const sym = encodeURIComponent(yahooSymbol(inst));
      const json = await get(`/v8/finance/chart/${sym}?range=${HISTORY.dailyRange}&interval=1d&includePrePost=false`, ctx);
      const { meta, candles } = parseChart(json, inst.market);
      if (!candles.length) throw new ProviderError('empty', 'Mum verisi yok');
      const quote = quoteFromMeta(meta, candles, inst.market);
      const series = mergeQuoteIntoSeries({ interval: '1d', candles }, quote, inst.market);
      return { quote, series };
    },

    async fetchIntraday(inst, ctx) {
      const sym = encodeURIComponent(yahooSymbol(inst));
      const json = await get(`/v8/finance/chart/${sym}?range=1d&interval=5m&includePrePost=false`, ctx);
      const { candles } = parseChart(json, inst.market);
      return { interval: '5m', candles };
    },

    async fetchNews(inst, ctx) {
      const q = encodeURIComponent(yahooSymbol(inst));
      const json = await get(`/v1/finance/search?q=${q}&newsCount=8&quotesCount=0&enableFuzzyQuery=false`, ctx);
      return (json?.news ?? []).map((n) => ({
        title: String(n.title ?? '').slice(0, 300),
        url: safeUrl(n.link),
        publisher: String(n.publisher ?? ''),
        time: finite(n.providerPublishTime) * 1000 || null,
      })).filter((n) => n.title && n.url);
    },

    async fetchFx(ctx) {
      const json = await get('/v8/finance/chart/TRY%3DX?range=5d&interval=1d', ctx);
      const rate = finite(json?.chart?.result?.[0]?.meta?.regularMarketPrice);
      if (!(rate > 0)) throw new ProviderError('empty', 'Kur yok');
      return rate;
    },

    async search(query, ctx) {
      const json = await get(`/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=8&newsCount=0`, ctx);
      return (json?.quotes ?? [])
        .filter((q) => q.quoteType === 'EQUITY' || q.quoteType === 'ETF')
        .map((q) => {
          const isBist = /\.IS$/i.test(q.symbol) || q.exchange === 'IST';
          return {
            symbol: isBist ? q.symbol.replace(/\.IS$/i, '') : String(q.symbol).replace(/-/g, '.'),
            market: isBist ? 'BIST' : 'US',
            name: q.longname || q.shortname || '',
            exchange: q.exchDisp || q.exchange || '',
          };
        })
        .filter((r) => r.market === 'BIST' || /NASDAQ|NYSE|NMS|NYQ|NGM|NCM|ASE|PCX|BATS|AMEX|NYSEArca/i.test(r.exchange));
    },
  };
}

export const yahoo = makeYahoo(
  'yahoo', 'Yahoo (kendi proxy)',
  (s) => (path) => (s.yahooProxyUrl ? [`${s.yahooProxyUrl}${path}`] : []),
  (s) => (s.yahooProxyUrl ? null : 'proxy adresi girilmedi'),
);

export const yahooPublic = makeYahoo(
  'yahooPublic', 'Yahoo (halka açık proxy)',
  () => (path) => PUBLIC_PROXIES.map((tpl) => tpl.replace('{url}', encodeURIComponent(YAHOO_ORIGIN + path))),
  (s) => (s.usePublicProxies ? null : 'kapalı'),
  { timeoutMs: 6_000, retry: false }, // flaky by nature: fail fast and move on
);
