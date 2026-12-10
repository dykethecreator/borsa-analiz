// Cloudflare Worker: minimal, locked-down CORS proxy for Yahoo Finance.
// Only forwards GET requests to two Yahoo paths, so it cannot be abused as an open proxy.
// Optional: set the ALLOWED_ORIGIN variable (e.g. https://KULLANICI.github.io) to answer only your app.

const UPSTREAM = 'https://query1.finance.yahoo.com';
const ALLOWED_PATHS = [/^\/v8\/finance\/chart\/[A-Za-z0-9.\-=%^]{1,24}$/, /^\/v1\/finance\/search$/];
const EDGE_CACHE_SECONDS = 30;

function cors(origin, allowed) {
  return {
    'Access-Control-Allow-Origin': allowed ? (origin || '*') : 'null',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const allowedOrigin = env.ALLOWED_ORIGIN
      ? env.ALLOWED_ORIGIN.split(',').map((s) => s.trim()).includes(origin)
      : true;
    const headers = cors(env.ALLOWED_ORIGIN ? origin : '*', allowedOrigin);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers });
    if (!allowedOrigin) return new Response('Forbidden origin', { status: 403, headers });

    const url = new URL(request.url);
    if (!ALLOWED_PATHS.some((re) => re.test(url.pathname))) {
      return new Response('Not found', { status: 404, headers });
    }

    const target = UPSTREAM + url.pathname + url.search;
    const cache = caches.default;
    const cacheKey = new Request(target, { method: 'GET' });
    let res = await cache.match(cacheKey);
    if (!res) {
      const upstream = await fetch(target, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36',
          Accept: '*/*',
        },
      });
      res = new Response(upstream.body, upstream);
      res.headers.set('Cache-Control', `public, max-age=${EDGE_CACHE_SECONDS}`);
      if (upstream.ok) ctx.waitUntil(cache.put(cacheKey, res.clone()));
    }
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
    out.headers.delete('Set-Cookie');
    return out;
  },
};
