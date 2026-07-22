/**
 * QNovaa history proxy — a stateless Cloudflare Worker (phases.md 1.5.10).
 *
 * WHY THIS EXISTS: incoming-transfer history needs a block-explorer index, and normal users will
 * never register for an Etherscan key. So this Worker holds ONE shared Etherscan V2 key server-side
 * (a Wrangler secret, never in the repo) and forwards the wallet's request to Etherscan. The wallet
 * ships only this Worker's URL — never a key.
 *
 * 🔒 PRIVACY (the 1.5.10 ADR): this is the ONE place QNovaa "phones home". It therefore:
 *   - keeps NO logs of addresses or IPs;
 *   - is a CLOSED relay — only `module=account` + `action∈{txlist,tokentx}` for known chains and a
 *     well-formed address pass; anything else is 400, so it can't be used as a general Etherscan key;
 *   - short-caches identical queries and rate-limits, to stay inside Etherscan's free tier.
 *
 * 🔒 It never sees, stores, or forwards key material of any kind — it moves PUBLIC address history
 * only. The wallet's crypto worker has no network access at all (ADR-014); this is main-thread only.
 */

export interface Env {
  /** The shared Etherscan V2 API key. Set with: `wrangler secret put ETHERSCAN_KEY`. */
  ETHERSCAN_KEY: string;
  /** Optional KV namespace for per-IP rate limiting. Bound in wrangler.toml as RATE. */
  RATE?: KVNamespace;
}

const ETHERSCAN_V2 = 'https://api.etherscan.io/v2/api';
const ALLOWED_ACTIONS = new Set(['txlist', 'tokentx']);
const ALLOWED_CHAINS = new Set(['1', '56', '97', '137']);
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

/** Cache successful upstream responses this long — absorbs repeat popup opens without new upstream hits. */
const CACHE_TTL_SECONDS = 45;
/** Per-IP budget within the window (generous for a human opening Activity; blocks scripted abuse). */
const RATE_LIMIT = 60;
const RATE_WINDOW_SECONDS = 60;

function corsHeaders(): Record<string, string> {
  // Beta: allow any origin (extension IDs vary per install). Tighten to the published
  // chrome-extension://<id> once the Web Store ID is fixed.
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

/** Best-effort per-IP rate limit. Fails OPEN if KV is unbound — availability over strictness. */
async function overRateLimit(env: Env, ip: string): Promise<boolean> {
  if (!env.RATE || ip === '') {
    return false;
  }
  const key = `rl:${ip}`;
  const current = Number((await env.RATE.get(key)) ?? '0');
  if (current >= RATE_LIMIT) {
    return true;
  }
  // Reset the TTL each write; good enough for abuse control (not a precise sliding window).
  await env.RATE.put(key, String(current + 1), { expirationTtl: RATE_WINDOW_SECONDS });
  return false;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }
    if (request.method !== 'GET') {
      return json({ status: '0', message: 'method not allowed', result: [] }, 405);
    }

    const url = new URL(request.url);
    const q = url.searchParams;
    const module = q.get('module');
    const action = q.get('action');
    const chainid = q.get('chainid');
    const address = q.get('address');

    // 🔒 CLOSED RELAY. Reject anything that is not the exact shape the wallet sends.
    if (
      module !== 'account' ||
      action === null ||
      !ALLOWED_ACTIONS.has(action) ||
      chainid === null ||
      !ALLOWED_CHAINS.has(chainid) ||
      address === null ||
      !ADDRESS_RE.test(address)
    ) {
      return json({ status: '0', message: 'bad request', result: [] }, 400);
    }

    const ip = request.headers.get('CF-Connecting-IP') ?? '';
    if (await overRateLimit(env, ip)) {
      return json({ status: '0', message: 'rate limited', result: [] }, 429);
    }

    // Build the upstream URL from an allowlisted param set — never forward the raw query, and inject
    // the key here so it is added ONLY to the server→Etherscan hop, never exposed to the client.
    const upstream = new URL(ETHERSCAN_V2);
    upstream.searchParams.set('chainid', chainid);
    upstream.searchParams.set('module', 'account');
    upstream.searchParams.set('action', action);
    upstream.searchParams.set('address', address);
    upstream.searchParams.set('startblock', q.get('startblock') ?? '0');
    upstream.searchParams.set('endblock', q.get('endblock') ?? '99999999');
    upstream.searchParams.set('page', q.get('page') ?? '1');
    upstream.searchParams.set('offset', q.get('offset') ?? '25');
    upstream.searchParams.set('sort', q.get('sort') === 'asc' ? 'asc' : 'desc');
    upstream.searchParams.set('apikey', env.ETHERSCAN_KEY);

    // Cache keyed on the PUBLIC query only (the key is not part of the cache key).
    const cacheKey = new Request(`${url.origin}${url.pathname}?${q.toString()}`, { method: 'GET' });
    const cache = caches.default;
    const cached = await cache.match(cacheKey);
    if (cached) {
      return new Response(cached.body, { status: cached.status, headers: mergeCors(cached) });
    }

    let upstreamResp: Response;
    try {
      upstreamResp = await fetch(upstream.toString(), {
        method: 'GET',
        headers: { Accept: 'application/json' },
        cf: { cacheTtl: CACHE_TTL_SECONDS, cacheEverything: true },
      });
    } catch {
      return json({ status: '0', message: 'upstream unavailable', result: [] }, 502);
    }

    const bodyText = await upstreamResp.text();
    const out = new Response(bodyText, {
      status: upstreamResp.status,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `public, max-age=${String(CACHE_TTL_SECONDS)}`,
        ...corsHeaders(),
      },
    });
    if (upstreamResp.ok) {
      ctx.waitUntil(cache.put(cacheKey, out.clone()));
    }
    return out;
  },
};

/** Re-attach CORS headers to a cached Response (cache stores them, but be explicit). */
function mergeCors(resp: Response): Headers {
  const headers = new Headers(resp.headers);
  for (const [k, v] of Object.entries(corsHeaders())) {
    headers.set(k, v);
  }
  return headers;
}
