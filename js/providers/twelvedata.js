// Twelve Data — CORS-enabled, free key (8 req/min, 800/day). Covers US; BIST depends on plan.
import { HISTORY } from '../config.js';
import { ProviderError } from '../net.js';
import { cleanCandles, quoteFromCandles, parseDateString, finite } from './normalize.js';

const BASE = 'https://api.twelvedata.com';

function symbolParams(inst) {
  return inst.market === 'BIST'
    ? `symbol=${encodeURIComponent(inst.symbol)}&exchange=BIST`
    : `symbol=${encodeURIComponent(inst.symbol)}`;
}

function check(json) {
  if (json?.status !== 'error') return json;
  const code = Number(json.code);
  const msg = String(json.message ?? 'Twelve Data hatası').slice(0, 160);
  if (code === 429) throw new ProviderError('rate', msg, { status: 429 });
  if (code === 401 || code === 403) throw new ProviderError('auth', msg, { status: code });
  if (code === 400 || code === 404) throw new ProviderError('notfound', msg, { status: code });
  throw new ProviderError('http', msg, { status: code });
}

function parseSeries(json, interval) {
  // Daily bars are date-only, so no time-zone offset is needed.
  const candles = cleanCandles((json.values ?? []).map((v) => ({
    t: parseDateString(v.datetime), o: v.open, h: v.high, l: v.low, c: v.close, v: v.volume,
  })));
  if (!candles.length) throw new ProviderError('empty', 'Mum verisi yok');
  return { interval, candles };
}

export const twelvedata = {
  name: 'twelvedata',
  label: 'Twelve Data',
  capabilities: { series: true, quote: true, intraday: true, news: false, fx: true, search: true },
  supports: () => true,
  configured: (s) => (s.keys.twelvedata ? null : 'API anahtarı yok'),

  async fetchSnapshot(inst, ctx) {
    const url = `${BASE}/time_series?${symbolParams(inst)}&interval=1day&outputsize=${HISTORY.dailyBars}&order=asc&apikey=${encodeURIComponent(ctx.settings.keys.twelvedata)}`;
    const json = check(await ctx.fetchJson(url));
    const series = parseSeries(json, '1d');
    const quote = quoteFromCandles(series.candles, inst.market, {
      currency: json.meta?.currency, exchange: json.meta?.exchange, time: Date.now(),
    });
    return { quote, series };
  },

  async fetchIntraday(inst, ctx) {
    const url = `${BASE}/time_series?${symbolParams(inst)}&interval=5min&outputsize=96&order=asc&apikey=${encodeURIComponent(ctx.settings.keys.twelvedata)}`;
    // Intraday datetimes are exchange-local; approximate with the fixed offset of the exchange.
    const json = check(await ctx.fetchJson(url));
    const offset = inst.market === 'BIST' ? 180 : -300;
    const candles = cleanCandles((json.values ?? []).map((v) => ({
      t: parseDateString(v.datetime, offset), o: v.open, h: v.high, l: v.low, c: v.close, v: v.volume,
    })));
    return { interval: '5m', candles };
  },

  async fetchFx(ctx) {
    const json = check(await ctx.fetchJson(`${BASE}/exchange_rate?symbol=USD/TRY&apikey=${encodeURIComponent(ctx.settings.keys.twelvedata)}`));
    const rate = finite(json.rate);
    if (!(rate > 0)) throw new ProviderError('empty', 'Kur yok');
    return rate;
  },

  // symbol_search works without a key, so it is also used as a search fallback.
  async search(query, ctx) {
    const json = check(await ctx.fetchJson(`${BASE}/symbol_search?symbol=${encodeURIComponent(query)}&outputsize=10`));
    return (json.data ?? [])
      .filter((d) => d.exchange === 'BIST' || d.country === 'United States')
      .filter((d) => /Stock|ETF/i.test(d.instrument_type ?? ''))
      .map((d) => ({
        symbol: d.symbol, market: d.exchange === 'BIST' ? 'BIST' : 'US',
        name: d.instrument_name ?? '', exchange: d.exchange ?? '',
      }));
  },
};
