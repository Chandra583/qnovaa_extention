---
title: Deploy runbook — proxy, env vars, store upload
type: release
status: draft
updated: 2026-08-03
tags: [qnovaa, release, deploy, 1.5.10, 1.8.1]
---

# Deploy runbook

The end-to-end sequence from "code is ready" to "installed from the Web Store". `history-proxy/README.md`
owns the Worker's mechanics and [[store-listing]] owns the listing copy — this file owns the
**order**, because two steps have dependencies that are easy to discover the hard way.

## 🔒 The two ordering traps

**1. The custom domain needs the DNS record to exist FIRST.** `wrangler.toml` binds
`history.qnovaa.com` as a `custom_domain` route. Deploying before the `history` record exists on the
qnovaa.com zone fails, or silently leaves the Worker reachable only at `*.workers.dev`.

**2. CORS can only be tightened AFTER the first store upload.** `worker.ts:38-41` currently sends
`Access-Control-Allow-Origin: *`, because extension IDs differ per install. `SECURITY.md` A7 owes
"tighten to the published extension id at store launch" — and that id does not exist until Google
assigns it. So the sequence is necessarily: **upload → read the id → tighten → verify → widen the
cohort.** Do not widen before tightening.

---

## Phase 0 — before anything (founder-owed, blocks everything)

- [ ] **1.7.5 red-team hour.** `SECURITY.md` §5b against a loaded build. Record the build SHA and
      the result. 🔒 Do not upload before this — mainnet is one click away in this build.
- [ ] **Deploy qnovaa.com**, then verify with `node scripts/check-privacy.mjs` in the site repo.
      🔒 A 200 is necessary and NOT sufficient — the SPA catch-all returns 200 for every path, which
      is exactly how a blank `/privacy` passed our checks and still got the item rejected on
      2026-08-07. The script fetches without JavaScript and asserts the body.
- [ ] **Make `privacy@qnovaa.com` a real mailbox** — the privacy page publishes it.

---

## Phase 1 — the history proxy *(OPTIONAL — see §2.0 before doing this)*

### 1.1 DNS (do this first — see trap 1)

In the Cloudflare dashboard, qnovaa.com zone → DNS:

| Type | Name | Target | Proxy |
|---|---|---|---|
| `CNAME` | `history` | `qnovaa.com` (anything works) | **Proxied — orange cloud, required** |

The Worker route intercepts before the origin is ever consulted, so the target is irrelevant; the
**orange cloud is not** — a grey-cloud (DNS-only) record bypasses Workers entirely.

### 1.2 Deploy the Worker

```bash
cd history-proxy
npm install -g wrangler
wrangler login

wrangler kv namespace create RATE     # optional; paste the id into wrangler.toml and uncomment
wrangler secret put ETHERSCAN_KEY     # free key from https://etherscan.io/apis — never in the repo
wrangler deploy
```

The Worker fails **open** without the KV namespace (no rate limiting), so it is optional for a
20-user cohort and worth adding before 100.

### 1.3 Verify the proxy before touching the extension

```bash
# a real query — expect HTTP 200 and JSON with a "result" array
curl -s "https://history.qnovaa.com/?module=account&action=txlist&chainid=97&address=0x0000000000000000000000000000000000000000" | head -c 200

# 🔒 the closed-relay guarantees — ALL of these must be 400, not 200
curl -s -o /dev/null -w "%{http_code} balance(should be 400)\n"  "https://history.qnovaa.com/?module=account&action=balance&chainid=97&address=0x0000000000000000000000000000000000000000"
curl -s -o /dev/null -w "%{http_code} chain 999(should be 400)\n" "https://history.qnovaa.com/?module=account&action=txlist&chainid=999&address=0x0000000000000000000000000000000000000000"
curl -s -o /dev/null -w "%{http_code} bad addr(should be 400)\n"  "https://history.qnovaa.com/?module=account&action=txlist&chainid=97&address=nope"
```

If any of the last three returns 200, **stop** — the relay is not closed and it can be used as a
general-purpose Etherscan key. That is the whole security property.

---

## Phase 2 — the release build

### 2.0 🚀 Shipping WITHOUT env vars — a supported path (founder decision, 2026-08-04)

**You can submit today with no `.env` at all.** Verified: build ✓, `pnpm release:package` 0
warnings, valid zip. All three vars fail safe when absent. Phase 1 (the proxy) and §2.1 below are
then **optional** — skip to §2.2.

What each one costs you if you ship without it:

| Unset | Cost | Severity |
|---|---|---|
| `VITE_FEEDBACK_URL` | The feedback entry point is hidden. Testers reach you some other way. | Low — collect feedback over the channel you already use |
| `VITE_HISTORY_PROXY_URL` | **Incoming transfers do not appear.** Activity shows outbound only, with an honest "add your Etherscan API key" notice. Users *can* paste their own key. | Medium — the first tester who receives tBNB and sees nothing will report it as a bug |
| `VITE_SENTRY_DSN` | **No crash reporting.** | ⚠️ **See below — this one has a hidden cost** |

⚠️ **The Sentry one breaks a gate you already wrote.** The staged rollout in [[RELEASE]] promotes
20 → 100 → 500 on "crash-free sessions ≥ 99.5% (Sentry)". With no DSN there is no such number, so
that criterion is unmeasurable and the promotion decision becomes a guess. Two honest options —
pick one deliberately rather than discovering it at stage 2:
- Set the DSN (it is ~10 minutes: create a project, copy the Client Key), **or**
- Amend the rollout criteria to something you *can* measure at this stage, and say so in
  [[RELEASE]]. Do not leave a numeric gate in the plan that nothing feeds.

🔒 Whichever you choose, none of this blocks **1.7.5** — the red-team hour is owed regardless, and
it is the only true blocker to uploading.

**Adding them later is cheap.** Set the var, rebuild, bump the patch version, upload a new version.
Users auto-update. Nothing about shipping without them is a one-way door.

### 2.1 Env vars — OPTIONAL. ⚠️ If you do set them, path matters and failure is silent

Create **`apps/extension/.env`**. 🔒 **Not the repo root.** `vite.config.ts` sets no `envDir`, so
Vite reads from its own directory; a repo-root `.env` is ignored *entirely*. Verified 2026-08-03 by
building with a marker value in each location — only the `apps/extension` one reached `dist`. Get
this wrong and the build succeeds, ships with no proxy, and Activity fails closed with "add your
Etherscan API key" while you believe it is configured.

```bash
# apps/extension/.env   ← this exact path. Not committed (.gitignore covers it).
VITE_HISTORY_PROXY_URL=https://history.qnovaa.com
VITE_SENTRY_DSN=https://<key>@<org>.ingest.sentry.io/<project>
VITE_FEEDBACK_URL=https://<your feedback form>
```

### 2.2 Build, gate, package

```bash
pnpm install --frozen-lockfile
pnpm build && pnpm typecheck && pnpm lint && pnpm test && pnpm gate
pnpm e2e                    # ⚠️ known flaky: ~1 failure per full run, a different test each time.
                            # Re-run the failing FILE alone to confirm; see memory.md §4.
pnpm release:package        # must print 0 warnings
```

### 2.3 Verify the env vars actually landed

Never trust that a `.env` was read — check the artifact:

*(Skip if you chose §2.0 and set nothing — there is nothing to verify.)*

```bash
grep -rc 'history.qnovaa.com' apps/extension/dist/assets/ | grep -v ':0'   # must match
grep -rc 'ingest.sentry.io'   apps/extension/dist/assets/ | grep -v ':0'   # must match

# 🔒 and the inverse — no secrets swept into the build
grep -rl 'ETHERSCAN_KEY\|apikey=[A-Z0-9]' apps/extension/dist/ ; echo "(empty above = clean)"
```

### 2.4 Load it and use it once

Load `apps/extension/dist` unpacked at `chrome://extensions`, then: create a wallet → Activity shows
incoming transfers with **no** API key prompt (proves the proxy is wired) → open PQ Lab and run it
(proves the demo ships in the real build).

---

## Phase 3 — store upload

Follow [[store-listing]] for the copy, screenshots and certification, and [[RELEASE]] for the
Privacy-practices tab. Then:

- [ ] Upload `release/qnovaa-0.1.0.zip`
- [ ] **Decide visibility.** [[RELEASE]] is right that *unlisted does not enforce cohort size* —
      anyone with the link installs, and links get forwarded. For a wallet that can reach mainnet,
      **Private + a trusted-tester Google Group** is a control; unlisted is only a convention.
- [ ] Submit. Review is hours to days; wallets draw extra scrutiny.

---

## Phase 4 — after the ID is assigned (see trap 2)

- [x] ~~Read the published extension ID~~ — **`pkcolhaeejebibefhanbhdnhkpadcgln`** (assigned 2026-08-04).
- [ ] Tighten `history-proxy/src/worker.ts` `corsHeaders()`:
      `'Access-Control-Allow-Origin': 'chrome-extension://pkcolhaeejebibefhanbhdnhkpadcgln'`
- [ ] `wrangler deploy`
- [ ] Reload the **store-installed** extension and confirm Activity still loads. If it breaks, the
      ID is wrong — recheck before rolling back, since a `*` rollback undoes the security fix.
- [ ] Record the ID in `memory.md` and mark `SECURITY.md` A7's follow-up discharged.
- [ ] **Only now** widen past the first cohort.

---

## Rollback

The Web Store has no "unpublish this version" — you publish a *newer* one. Keep the previous zip in
`release/`, bump the patch, re-upload the known-good build. That is why artifacts are versioned and
retained.

For the proxy, `wrangler rollback` reverts the Worker. Note the two are independent: a bad proxy
deploy does **not** require a new extension version, because the URL is stable — which is the whole
reason `history.qnovaa.com` is a published contract rather than a `*.workers.dev` URL.
