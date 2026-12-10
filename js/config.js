// Central constants. Tunables live here so modules stay free of magic numbers.

export const APP_VERSION = '1.2.0';

export const STORE_KEY = 'bs:v1';
export const CACHE_PREFIX = 'bc:';
export const SCHEMA_VERSION = 1;

export const MARKETS = {
  BIST: { label: 'Borsa İstanbul', currency: 'TRY', tz: 'Europe/Istanbul', open: [10, 0], close: [18, 0] },
  US: { label: 'ABD', currency: 'USD', tz: 'America/New_York', open: [9, 30], close: [16, 0] },
};

export const TTL = {
  minRefreshMs: 60_000,          // skip refetch if snapshot younger than this (unless forced)
  snapshotOpenMs: 60_000,        // freshness while market is open
  snapshotClosedMs: 6 * 3600_000, // freshness while market is closed
  newsMs: 30 * 60_000,
  fxMs: 15 * 60_000,
};

export const NET = {
  timeoutMs: 10_000,
  retryDelayMs: 600,
  maxConcurrent: 3,
  maxQueueWaitMs: 20_000,
  defaultCooldownMs: 60_000,
};

// Requests per minute per provider (token bucket), plus optional daily caps.
export const RATE_LIMITS = {
  yahoo: { perMin: 30 },
  yahooPublic: { perMin: 10 },
  twelvedata: { perMin: 8, perDay: 800 },
  alphavantage: { perMin: 5, perDay: 25 },
  finnhub: { perMin: 50 },
};

export const HISTORY = {
  dailyRange: '2y',       // Yahoo range
  dailyBars: 500,         // Twelve Data outputsize
};

export const PUBLIC_PROXIES = [
  'https://corsproxy.io/?url={url}',
  'https://api.allorigins.win/raw?url={url}',
];

export const DEFAULT_SETTINGS = {
  providerOrder: ['yahoo', 'twelvedata', 'alphavantage', 'finnhub', 'yahooPublic'],
  yahooProxyUrl: '',
  usePublicProxies: true,
  keys: { twelvedata: '', alphavantage: '', finnhub: '' },
  baseCurrency: 'TRY',
  commissionPct: 0,
};
