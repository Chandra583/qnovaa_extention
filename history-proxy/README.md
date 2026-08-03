# QNovaa history proxy

A tiny stateless Cloudflare Worker that lets QNovaa show **incoming transfers with no per-user API
key**. It holds one shared Etherscan V2 key server-side and forwards the wallet's history request to
Etherscan. See the 1.5.10 ADR in `architecture.md` for the privacy rationale and trade-offs.

- **No database, no indexer.** Etherscan V2 already serves all chains (ETH 1, BSC 56/97, Polygon 137)
  from one endpoint with one key.
- **Closed relay.** Only `module=account` + `action∈{txlist,tokentx}` for known chains and a
  well-formed `0x…` address pass; everything else is `400`.
- **No logs** of addresses or IPs. Short response cache + per-IP rate limit keep us inside
  Etherscan's free tier.

## One-time deploy

Prereqs: a free [Cloudflare account](https://dash.cloudflare.com/sign-up) and Node.

```bash
cd history-proxy
npm install -g wrangler          # Cloudflare CLI
wrangler login                   # opens a browser to authorise

# (optional but recommended) create the rate-limit KV namespace, then paste the id into wrangler.toml
wrangler kv namespace create RATE

# store the shared Etherscan key as a SECRET (get a free key at https://etherscan.io/apis)
wrangler secret put ETHERSCAN_KEY   # paste the key when prompted — it never touches the repo

wrangler deploy
```

`wrangler deploy` prints your Worker URL, e.g. `https://qnovaa-history.<you>.workers.dev`.

## Wire the wallet to it

Put that URL in the extension build's env — ⚠️ **`apps/extension/.env`, NOT the repo root** (not
committed):

```bash
# apps/extension/.env    ← this exact path
VITE_HISTORY_PROXY_URL=https://qnovaa-history.<you>.workers.dev
```

🔒 **The path matters and the failure is silent.** `vite.config.ts` sets no `envDir`, so Vite reads
`.env` from its root — the config file's own directory, `apps/extension/`. A `.env` at the repo
root is **ignored entirely** (verified 2026-08-03 by building with a marker value in each location:
only the `apps/extension` one reaches `dist`). Put it in the wrong place and the build succeeds,
ships with no proxy URL, and the Activity tab fails closed with "add your Etherscan API key" — a
correct fail-closed, but a baffling one when you believe you configured the proxy.

Verify it actually landed, every time:

```bash
pnpm --filter extension build
grep -rc 'history.qnovaa.com' apps/extension/dist/assets/ | grep -v ':0' # must print a match
```

Rebuild the extension (`pnpm build`) and incoming transfers work with no key entered.

## Smoke test

```bash
curl "https://qnovaa-history.<you>.workers.dev/?chainid=56&module=account&action=txlist\
&address=0x0000000000000000000000000000000000000000&startblock=0&endblock=99999999\
&page=1&offset=25&sort=desc"
# → Etherscan JSON envelope { "status": "...", "message": "...", "result": [...] }

# a disallowed action is refused:
curl -s "https://qnovaa-history.<you>.workers.dev/?chainid=56&module=account&action=balance&address=0x00…00" | head
# → {"status":"0","message":"bad request","result":[]}   (HTTP 400)
```

## Cost / scale note

Etherscan's free tier is ~5 req/s and 100k calls/day, shared across all your users. The cache and
rate limit stretch that a long way, but at real scale you'll want a paid Etherscan plan — swap the
key, no code change.
