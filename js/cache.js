// TTL cache on top of localStorage. Only touches keys under CACHE_PREFIX, so evicting
// it can never destroy user data (stored under the 'bs:' prefix by Store).
import { CACHE_PREFIX } from './config.js';

const k = (key) => CACHE_PREFIX + key;

function cacheKeys() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(CACHE_PREFIX)) out.push(key);
  }
  return out;
}

/** Returns { value, savedAt, ageMs, fresh } or null. Stale entries are still returned. */
export function cacheGet(key, now = Date.now()) {
  let raw;
  try { raw = localStorage.getItem(k(key)); } catch { return null; }
  if (!raw) return null;
  try {
    const e = JSON.parse(raw);
    const ageMs = now - e.t;
    return { value: e.v, savedAt: e.t, ageMs, fresh: ageMs < e.ttl };
  } catch {
    localStorage.removeItem(k(key));
    return null;
  }
}

/** Evict the oldest cache entries until roughly `fraction` of them are gone. */
export function evictOldest(fraction = 0.3) {
  const entries = cacheKeys().map((key) => {
    let t = 0;
    try { t = JSON.parse(localStorage.getItem(key)).t || 0; } catch { /* corrupt → oldest */ }
    return { key, t };
  }).sort((a, b) => a.t - b.t);
  const n = Math.max(1, Math.ceil(entries.length * fraction));
  entries.slice(0, n).forEach((e) => localStorage.removeItem(e.key));
  return n;
}

export function cacheSet(key, value, ttlMs, now = Date.now()) {
  const payload = JSON.stringify({ t: now, ttl: ttlMs, v: value });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      localStorage.setItem(k(key), payload);
      return true;
    } catch (err) {
      if (!isQuotaError(err) || cacheKeys().length === 0) return false;
      evictOldest(attempt === 2 ? 1 : 0.3);
    }
  }
  return false;
}

export function cacheDelete(key) {
  localStorage.removeItem(k(key));
}

export function cacheClear() {
  cacheKeys().forEach((key) => localStorage.removeItem(key));
}

export function cacheSizeBytes() {
  return cacheKeys().reduce((sum, key) => sum + key.length + (localStorage.getItem(key)?.length ?? 0), 0) * 2;
}

function isQuotaError(err) {
  return err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014);
}
