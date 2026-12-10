// Alpha Vantage — CORS-enabled, free key, US only, 25 requests/day, ~100 daily bars (compact).
import { ProviderError } from '../net.js';
import { cleanCandles, quoteFromCandles, parseDateString } from './normalize.js';

const BASE = 'https://www.alphavantage.co/query';

function check(json) {
  if (json?.['Error Message']) throw new ProviderError('notfound', 'Sembol bulunamadı');
  const info = json?.Note || json?.Information;
  if (info) {
    const daily = /per day|daily|25 requests/i.test(info);
    throw new ProviderError('rate', daily ? 'Alpha Vantage günlük kotası doldu' : 'Alpha Vantage limit',
      { retryAfterMs: daily ? Infinity : 60_000 });
  }
  return json;
}

export const alphavantage = {
  name: 'alphavantage',
  label: 'Alpha Vantage',
  capabilities: { series: true, quote: true, intraday: false, news: false, fx: false, search: false },
  supports: (market) => market === 'US',
  configured: (s) => (s.keys.alphavantage ? null : 'API anahtarı yok'),

  async fetchSnapshot(inst, ctx) {
    const url = `${BASE}?function=TIME_SERIES_DAILY&symbol=${encodeURIComponent(inst.symbol)}&outputsize=compact&apikey=${encodeURIComponent(ctx.settings.keys.alphavantage)}`;
    const json = check(await ctx.fetchJson(url));
    const ts = json['Time Series (Daily)'];
    if (!ts) throw new ProviderError('parse', 'Alpha Vantage yanıtı tanınmadı');
    const candles = cleanCandles(Object.entries(ts).map(([d, v]) => ({
      t: parseDateString(d), o: v['1. open'], h: v['2. high'], l: v['3. low'], c: v['4. close'], v: v['5. volume'],
    })));
    const series = { interval: '1d', candles };
    return { quote: quoteFromCandles(candles, inst.market, { time: Date.now() }), series };
  },
};
