// Network primitives: timeout + single retry, typed errors, token-bucket rate limiting,
// per-provider cooldowns and daily quotas, and a global concurrency gate.
import { NET, RATE_LIMITS } from './config.js';

export class ProviderError extends Error {
  /**
   * kind: 'network' | 'timeout' | 'http' | 'rate' | 'auth' | 'notfound' | 'parse' | 'unsupported' | 'empty'
   */
  constructor(kind, message, { status, retryAfterMs } = {}) {
    super(message);
    this.name = 'ProviderError';
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function parseRetryAfter(res) {
  const h = res.headers.get('Retry-After');
  if (!h) return undefined;
  const secs = Number(h);
  if (Number.isFinite(secs)) return secs * 1000;
  const at = Date.parse(h);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : undefined;
}

async function fetchOnce(url, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, { signal: ctrl.signal, cache: 'no-store', credentials: 'omit' });
  } catch (err) {
    throw new ProviderError(err.name === 'AbortError' ? 'timeout' : 'network',
      err.name === 'AbortError' ? 'Zaman aşımı' : 'Ağ hatası (CORS veya bağlantı)');
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 429) {
    throw new ProviderError('rate', 'İstek limiti aşıldı', { status: 429, retryAfterMs: parseRetryAfter(res) });
  }
  if (res.status === 401 || res.status === 403) throw new ProviderError('auth', `Yetki hatası (${res.status})`, { status: res.status });
  if (res.status === 404) throw new ProviderError('notfound', 'Sembol bulunamadı', { status: 404 });
  if (!res.ok) throw new ProviderError('http', `HTTP ${res.status}`, { status: res.status });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new ProviderError('parse', 'Geçersiz yanıt (JSON değil)');
  }
}

/** GET JSON with timeout; retries once on network/timeout/5xx (unless retry=false), never on 4xx. */
export async function fetchJson(url, { timeoutMs = NET.timeoutMs, retry = true } = {}) {
  try {
    return await fetchOnce(url, timeoutMs);
  } catch (err) {
    const retryable = err.kind === 'network' || err.kind === 'timeout' || (err.kind === 'http' && err.status >= 500);
    if (!retry || !retryable) throw err;
    await sleep(NET.retryDelayMs);
    return fetchOnce(url, timeoutMs);
  }
}

// ---------------------------------------------------------------- rate limiting

class TokenBucket {
  constructor(perMin) {
    this.capacity = perMin;
    this.tokens = perMin;
    this.refillPerMs = perMin / 60_000;
    this.last = Date.now();
  }
  #refill() {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + (now - this.last) * this.refillPerMs);
    this.last = now;
  }
  /** ms to wait until a token is available (0 = available now). */
  waitMs() {
    this.#refill();
    return this.tokens >= 1 ? 0 : Math.ceil((1 - this.tokens) / this.refillPerMs);
  }
  take() { this.#refill(); this.tokens -= 1; }
}

const todayKey = () => new Date().toISOString().slice(0, 10);
const msUntilUtcMidnight = () => {
  const d = new Date();
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1) - d.getTime();
};

/** Per-provider limiter: token bucket + cooldown + persistent daily counter. */
export class ProviderLimiter {
  constructor(name, { perMin, perDay } = RATE_LIMITS[name] ?? { perMin: 30 }) {
    this.name = name;
    this.bucket = new TokenBucket(perMin);
    this.perDay = perDay;
    this.cooldownUntil = 0;
  }

  #dayKey() { return `bq:${this.name}:${todayKey()}`; }
  usedToday() { return Number(localStorage.getItem(this.#dayKey()) || 0); }

  /** Reason this provider cannot be used right now, or null. */
  blockedReason() {
    if (Date.now() < this.cooldownUntil) {
      return `soğumada (${Math.ceil((this.cooldownUntil - Date.now()) / 1000)} sn)`;
    }
    if (this.perDay && this.usedToday() >= this.perDay) return 'günlük kota doldu';
    return null;
  }

  cooldown(ms = NET.defaultCooldownMs) {
    this.cooldownUntil = Math.max(this.cooldownUntil, Date.now() + ms);
  }

  exhaustForToday() { this.cooldown(msUntilUtcMidnight()); }

  /** Wait for a token (up to maxWaitMs), then consume it. Throws 'rate' if it would wait too long. */
  async acquire(maxWaitMs = NET.maxQueueWaitMs) {
    const blocked = this.blockedReason();
    if (blocked) throw new ProviderError('rate', blocked);
    const wait = this.bucket.waitMs();
    if (wait > maxWaitMs) throw new ProviderError('rate', 'İstek kuyruğu dolu');
    if (wait > 0) await sleep(wait);
    this.bucket.take();
    if (this.perDay) {
      try { localStorage.setItem(this.#dayKey(), String(this.usedToday() + 1)); } catch { /* ignore */ }
    }
  }
}

/** Limits how many async tasks run at once. */
export class Gate {
  constructor(max = NET.maxConcurrent) {
    this.max = max;
    this.active = 0;
    this.queue = [];
  }
  async run(task) {
    if (this.active >= this.max) await new Promise((r) => this.queue.push(r));
    this.active++;
    try {
      return await task();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}
