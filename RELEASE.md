# Releasing QNovaa Wallet

The runbook for phases.md **1.8.4**. Covers cutting a build, uploading it, and widening the beta
cohort 20 → 100 → 500.

## Cut a release

```bash
pnpm install --frozen-lockfile
pnpm build && pnpm typecheck && pnpm lint && pnpm test && pnpm gate && pnpm e2e   # everything green first
pnpm version:bump minor          # or patch / major / an explicit 0.1.0
#   → edit CHANGELOG.md's new section, then:
git commit -am "release: v0.1.0"
pnpm build                       # rebuild so dist/ carries the NEW version
pnpm release:package             # verifies the artefact, writes release/qnovaa-0.1.0.zip
git tag -a v0.1.0 -m "v0.1.0" && git push origin v0.1.0
```

`release:package` refuses to produce a zip if the built manifest has drifted from the audited one —
permissions beyond `storage`, a relaxed CSP, `host_permissions`, `content_scripts`, or a stray
`.env` inside `dist/`. That check runs against the **bytes being uploaded**, not the source, which
is the only place a build-time injection would show up.

It also warns (without blocking) about store-listing gaps: missing `icons`, missing `description`,
and a name still carrying `(dev)`. Those block the Web Store upload, not the build. **All three are
satisfied as of the brand-asset work** — if any warning reappears, the manifest has regressed.

## Upload

1. [Chrome Web Store dev console](https://chrome.google.com/webstore/devconsole) → your item →
   **Package** → upload `release/qnovaa-<version>.zip`.
2. Fill the listing (task 1.8.1): icons and promo tiles from `brand/store/` (see `brand/README.md`
   — upload the `-white-bg` or `-purple-bg` tiles, never `-transparent`), screenshots (≥1 at
   1280×800), and the **privacy policy URL: `https://qnovaa.com/privacy`**. `name` and
   `description` ship in the manifest and need no re-entry.
   🔒 **Verify with `node scripts/check-privacy.mjs` in the SITE repo — never with a status code.**
   ⚠️ This paragraph previously said `/privacy` "resolves via `vercel.json`'s SPA rewrite (already
   configured)". That was the load-bearing wrong assumption behind the 2026-08-07 rejection: the
   rewrite resolves the **route**, never the **content**. It returns 200 for *every* path while
   serving the homepage shell, so a curl for 200 can never fail. `/privacy` is now a REAL prerendered
   file (`dist/privacy/index.html`) with an explicit rewrite ahead of the catch-all. The check
   asserts on the body — title, contact address, policy prose — because a reviewer hitting a blank
   page there is an
   automatic rejection.
3. Fill the **Privacy practices** tab — copy verbatim from the next section.
4. Submit. Review typically takes hours to a few days; a wallet may draw extra scrutiny.

## Privacy practices — paste-ready text

Every field below is a claim the build must actually satisfy. If you change the manifest, the CSP,
or the network surface, **re-check this section before the next upload** — a stale justification
here is a policy violation, not a typo.

### Single purpose

> QNovaa Wallet is a self-custody cryptocurrency wallet. It generates and stores an encrypted key
> vault on the user's own device, displays balances and transaction history for the addresses that
> vault controls, and signs transactions the user explicitly approves. It does nothing else.

### Permission: `storage` — the only permission requested

> The wallet needs local persistence for one reason: the user's key vault must survive the popup
> closing and the browser restarting, or the wallet would be unusable — every session would require
> re-importing a recovery phrase.
>
> What is stored is an AES-256-GCM encrypted vault envelope (`qnovaa.vault.envelope.v1`), plus
> non-secret material: the WebAuthn credential ID, the selected network, the user's token list,
> currency and history preferences, a pending-transaction ledger used for nonce management, and
> cached balances and prices for display.
>
> No seed phrase, private key, or key-encryption key is ever written in plaintext. The decrypted
> vault exists only inside a dedicated Web Worker and is destroyed when the popup closes; there is
> no background session key. `chrome.storage` is local only — no `storage.sync`, so nothing is
> uploaded to a Google account.

### Host permissions: none requested

Pre-empt the reviewer question — a wallet with no `host_permissions` looks unusual until explained:

> The extension declares no host permissions and injects no content scripts. It never reads or
> modifies any web page, and it exposes no provider object to websites. Its network calls are
> ordinary CORS-permitted `fetch()` requests from extension pages to public blockchain RPC
> endpoints, which is why no host permission is required.

### Remote code: **No**

> No. All code is contained in the uploaded package. The CSP includes `wasm-unsafe-eval` solely to
> instantiate a WebAssembly module that ships inside the package — `hash-wasm` 4.12.0, used for
> Argon2id passphrase key derivation, because WebCrypto provides no Argon2 and PBKDF2 is materially
> weaker against GPU attack on a permanent recovery path. Nothing is fetched and evaluated at
> runtime: no remote scripts, no `eval`, no dynamic `import()` of a remote URL, and no `.wasm` file
> is even emitted separately (it is inlined into the bundle).

Verify before each upload — this must print nothing:

```bash
find apps/extension/dist -name '*.wasm'   # empty: wasm is inlined in the bundle, not fetched

# Quote-anchored on purpose: 'wasm-unsafe-eval' CONTAINS the substring "unsafe-eval", so an
# unanchored grep flags the legitimate directive and cries wolf on every release.
grep -o "'unsafe-inline'\|'unsafe-eval'" apps/extension/dist/manifest.json   # empty: no bare eval
```

### Data usage — read this before certifying

⚠ **Founder decision, and the one place a careless "we collect nothing" would be false.**

The wallet itself has no accounts, no analytics, and no telemetry on by default. But several
outbound paths send data to servers, and the disclosure has to account for every one:

| Path | What leaves the device | On by default? |
|---|---|---|
| Public RPC endpoints (BSC/ETH/Polygon) | Wallet address, in ordinary chain queries | Yes — unavoidable for any wallet |
| QNovaa history proxy (Cloudflare Worker) | Wallet address + IP, so the proxy can inject the shared Etherscan key server-side | **Yes** (ADR-020) |
| Etherscan directly | Address + the user's own API key | Only if the user supplies a key |
| CoinGecko (`popup/tx/prices.ts`) | IP only — a FIXED id list covering every supported coin, never the user's holdings, so the request is identical for every wallet | No — off by default (`fiat-settings.ts`) |
| Sentry | Scrubbed error reports, no addresses or tx hashes, no session replay | Only if `VITE_SENTRY_DSN` is set |

⚠️ **CoinGecko was missing from this table until 2026-08-11**, when compliance Pass 2 flagged it as
an undisclosed destination — the policy said "three network paths" and the wallet had four. The
omission was a year of prose drift, not a code change. This table is now generated-checked: Pass 2
scans the built bundle for literal hostnames and fails on any that the published policy does not
mention, so a new destination cannot be added without either disclosing it or failing the gate.

The honest reading: because the QNovaa proxy is **our** server and it receives wallet addresses
correlated with IP addresses, we do transmit user data to a first-party server by default. Disclose
it. Do **not** tick "does not collect or use user data" without first deciding either to (a) declare
the proxy flow and cover it in the qnovaa.com privacy policy, or (b) ship with incoming history
default-off so the proxy is opt-in. Option (a) is the current build's behaviour.

Mitigations worth stating in the policy, all asserted in `SECURITY.md` A7: the proxy keeps **no
logs**, sets **no cookies**, and is a **closed relay** — it accepts only `module=account` with
`action ∈ {txlist, tokentx}` for known chains, so it cannot be turned into a general Etherscan
key. Two escape hatches are first-class and e2e-asserted: disabling the feature sends **zero**
requests, and supplying your own Etherscan key bypasses QNovaa entirely.

**`SECURITY.md` A7 is canonical for this flow.** If the two ever disagree, A7 wins and this section
must be re-synced.

The certification checkboxes at the bottom of the tab (no selling data, no unrelated use, no
creditworthiness use) are all satisfiable as-is.

### ⚠ Pre-launch action carried over from SECURITY.md A7

The proxy's CORS policy is currently open enough for local builds. A7's stated follow-up is
**"tighten proxy CORS to the published extension id at store launch"** — which cannot be done until
Google assigns the public extension id, i.e. after the first upload. Sequence it deliberately:
upload → read the assigned id → tighten the Cloudflare Worker's CORS allowlist to
`chrome-extension://<published-id>` → verify Activity still loads → only then widen the cohort.

## Staged rollout — 20 → 100 → 500

> **Read this before picking a visibility.** phases.md 1.8.1 says *unlisted*, but **unlisted does
> not enforce cohort size** — anyone with the link can install, and links get forwarded. If the
> 20 → 100 → 500 staging is meant to *limit blast radius* rather than merely pace invitations, you
> need **Private** visibility with a trusted-tester list (a Google Group), which Google enforces at
> install time. Unlisted + link discipline is a convention; private + group is a control.
> For a pre-beta wallet that can move real money on mainnet, prefer the control.

| Stage | Cohort | Promote when |
|---|---|---|
| 1 | 20 | 72h with no P0/P1, crash-free sessions ≥ 99.5% (Sentry), no unresolved fund-safety report |
| 2 | 100 | 1 week at stage 1 clean, plus ≥5 testers who completed a real send on testnet |
| 3 | 500 | 2 weeks at stage 2 clean, and mainnet opt-in exercised by ≥10 testers without incident |

Crash-free rate comes from Sentry (task 1.8.2, `VITE_SENTRY_DSN` must be set in the release build —
it is **not** set by default, so verify a test error arrives before trusting an empty dashboard).

**Rolling back:** the Web Store has no "unpublish this version" — you publish a *newer* version.
Keep the previous zip in `release/` so you can bump the patch number and re-upload the known-good
build immediately. This is why the artefacts are versioned and kept.

## Before the first public release

Owed by the founder, not by code:

- **1.7.5** manual red-team hour — SECURITY.md §5b checklist, record the SHA and result
- ✅ **Privacy policy WRITTEN** — `src/pages/Privacy.jsx` + the `/privacy` route in the qnovaa.com
  repo, linked from the footer. Still owed: **deploy the site** so `https://qnovaa.com/privacy`
  is live, and make `privacy@qnovaa.com` a real mailbox (the page publishes it).
- **1.8.1** store listing — remaining: the **privacy policy page on qnovaa.com** (the store rejects
  a wallet without a reachable policy URL), screenshots, and the data-usage certification decision
  flagged in *Privacy practices* above. Assets, name, description and the justification text are done.
- ⚪ **OPTIONAL as of 2026-08-04** — `VITE_SENTRY_DSN` and `VITE_FEEDBACK_URL`. The founder chose to
  ship without env vars to move faster; verified that a build with **no `.env` at all** passes
  `release:package` with 0 warnings. See `deploy-runbook.md` §2.0 for what each costs.
  ⚠️ **But note the knock-on:** the staged-rollout table above gates promotion on "crash-free
  sessions ≥ 99.5% (Sentry)". With no DSN that number does not exist. Either set the DSN before
  stage 2, or amend that criterion — do not leave a numeric gate that nothing feeds.
- Confirm the Step 1.8 DONE-when: a thrown test error reaches Sentry with no PII
  *(only applicable once a DSN is set — Step 1.8 cannot be marked DONE without it)*
