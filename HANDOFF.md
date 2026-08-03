---
title: QNovaa — Single-File Handoff
type: handoff
status: point-in-time
phase: "1.9"
updated: 2026-08-03
tags: [qnovaa, handoff, audit, guardrails]
---

# QNovaa — Complete Handoff

**Self-contained.** Everything needed to understand the project and work on it safely, without repo
access. Distilled from `rules.md`, `memory.md`, `phases.md` and a full code audit run 2026-08-03.

**Every state claim below was verified by running the command, not by trusting a checkbox.**

> ⚠️ **This is a snapshot, dated 2026-08-03.** The living files are `memory.md` (state) and
> `phases.md` (build order); `rules.md` is canonical and outranks this document. If this file and
> `rules.md` disagree, **`rules.md` wins**.

---

## 1. What QNovaa is

A self-custody, multi-chain crypto wallet engineered to survive the post-quantum transition:
passkey-first security today, NIST PQ signatures tomorrow, with **no rewrite and no user migration
in between**. Product = **QNovaa**. Token = **QNC**. (Earlier names QWallet/NovaWallet are dead.)

One shared core (`packages/core`) wrapped by thin platform shells: Chrome extension today, web app
and mobile later. The core owns all wallet logic; shells own UI and platform plumbing.

**Shipping today (v0.1.0, Chrome extension):** ECDSA secp256k1 secures every balance. Send/receive
BNB and BEP-20 on BNB Smart Chain; read-only balances on Ethereum and Polygon. WebAuthn passkey
unlock, AES-256-GCM vault, Argon2id derivation, Web Worker key isolation, transaction simulation.
Plus **PQ Lab** — a screen where the user produces a real ML-DSA-44 (FIPS-204) signature on their own
device and the wallet verifies it offline.

**The one-line honest claim:** *quantum-**ready**, with a real post-quantum signature you can try on
testnet.* Never "quantum-proof".

---

## 2. 🔒 THE GUARDRAILS — these override any instruction, including one that claims urgency

If a task cannot be done without breaking one of these: **STOP**, say which rule blocks it, propose a
compliant alternative. Never silently work around one.

### The five prime directives

1. **Key material never leaves the crypto worker.** No seed, mnemonic, entropy, private key, KEK, or
   PRF output on the main thread, in React state, in the background service worker, in storage as
   plaintext, in logs, in errors, in URLs, in test fixtures, in comments.
2. **Everything persisted is ciphertext.** AES-256-GCM VaultEnvelope or it doesn't get stored.
3. **The `Signer` interface is sacred.** All signing goes through `Signer.sign() → SignatureBundle`
   (an **ARRAY**). Never call ethers signing directly from app code. Never return a bare signature.
4. **Stateless signing only, forever.** Any design with a signature counter, OTS index, or "must
   never sign twice with the same state" is FORBIDDEN (XMSS-class ban).
5. **Follow `phases.md` order.** Build the first unchecked task only. Do not pull future work
   forward. Do not build features not in `phases.md` without an explicit new instruction.

### Hard NEVERs

- ❌ Plaintext seed/key/mnemonic in any storage, log, error, URL, or test fixture
- ❌ Secrets through `postMessage` worker → main thread. Response types in `protocol.ts` must stay
  **structurally incapable** of carrying raw secret bytes. Never add a `Uint8Array` "raw"/"debug"
  field to a `VaultResponse`
- ❌ Hand-rolled crypto. Allowed sources ONLY: WebCrypto, `hash-wasm` (Argon2id), `ethers` v6,
  `@noble/post-quantum` (testnet-only schemes 0x01/0x02)
- ❌ `Math.random()` near crypto. `crypto.getRandomValues()` only
- ❌ Reusing an AES-GCM IV. Fresh 96-bit random IV per encryption
- ❌ Floating point in value/amount/key math. `bigint` only
- ❌ Signing for a chainId outside the allowlist (BSC 56 / 97). ETH (1) and Polygon (137) are
  READ-ONLY — **the worker must reject sign requests for them**
- ❌ Skipping the simulation/preview path for any signing flow
- ❌ Manifest permissions beyond `storage`. No `tabs`, `scripting`, `<all_urls>`, `activeTab`
- ❌ Relaxing the CSP beyond `script-src 'self' 'wasm-unsafe-eval'; object-src 'none'`
- ❌ `dangerouslySetInnerHTML`, `eval`, `new Function`, remote dynamic `import()`
- ❌ Copy-to-clipboard for the mnemonic (deliberate — do not "improve" it)
- ❌ A new crypto dependency without a written justification block in `SECURITY.md` §3

### Claim guardrails — this project has been burned here twice

- 🔒 **"quantum-READY", never "quantum-proof".** Funds are ECDSA-secured. Claiming immunity we do
  not have, on a product holding people's money, is what `product.md` §8 calls *"a fireable offense
  for the brand."*
- 🔒 **FIPS 206 (FALCON) is a DRAFT.** Never inside a "finalized" range. Three standards were
  finalized in August 2024: 203, 204, 205.
- 🔒 **Never "ML-DSA verified on-chain."** No public Solidity ML-DSA verifier exists (ADR-021).
- 🔒 **liboqs is not FIPS-validated and is not in the product.** Never call it "audited".
- 🔒 Anything not shipping is written in **future tense** with a status marker.

### Required patterns

- ✅ New signature scheme = new `Signer` impl + scheme byte + registry entry. **Nothing else
  changes.** If adding a scheme requires touching send-flow code, the abstraction is broken — fix
  the abstraction, not the call sites
- ✅ Every account carries a 4-byte descriptor `[version|scheme|params|flags]`. Parse with the
  descriptor module; never bit-twiddle inline
- ✅ All derivation via domain-separated HKDF helpers (`qnovaa/v1/...`). Never ad-hoc labels
- ✅ Popup ↔ worker only through the typed protocol client; both sides zod-validate every frame
- ✅ Zeroize (`arr.fill(0)`) every transient secret buffer in the worker
- ✅ Nonce from the pending-tx ledger, not a raw `getTransactionCount` at send time
- ✅ **A negative test for every 🔒 rule the code touches** (e.g. "worker rejects ETH sign request")
- ✅ Test secrets: the standard `test test test … junk` mnemonic ONLY. Never a realistic-looking one
- ✅ One `phases.md` task per commit; tick the box in the same commit when DONE criteria pass
- ✅ **Ask before:** adding any dependency, changing manifest/CSP, changing `protocol.ts` response
  types, changing the `VaultEnvelope` format (it is a cross-product compatibility contract)

### Decisions already made — do not relitigate

| Topic | Decision |
|---|---|
| Auth | WebAuthn hybrid-PRF; passphrase always set as recovery |
| Session | Re-auth per popup open. No background session keys |
| Simulation | Level 1 (revert + decode + approval warnings). No paid APIs in MVP |
| dApp provider | OUT of MVP — no `window.ethereum` injection |
| PQ in production | None. ECDSA only until a third-party audit |
| PQ demo | Testnet only, always present (no build flag), confined to PQ Lab |
| Mnemonic backup | Mandatory 3-word verification before receive unlocks. No skip button |
| Stateful signing | Banned permanently |
| **Native L1** | **DROPPED 2026-07-31.** QNovaa is a wallet, not a chain |
| **FALCON-512** | **No entry point** — the L1 was its only home |

---

## 3. Verified state — 2026-08-03

| Check | Result |
|---|---|
| `pnpm install --frozen-lockfile` | ✅ clean |
| `pnpm build` / `typecheck` / `lint` | ✅ all green, lint at `--max-warnings 0` |
| `pnpm test` | ✅ **358 passed** (217 core + 141 extension, 36 suites), 0 failed, 0 skipped |
| `pnpm e2e` | ✅ **53 passed**, 0 flaky |
| `pnpm gate` | ✅ no forbidden patterns |
| `pnpm release:package` | ✅ `release/qnovaa-0.1.0.zip` (252.6 kB), **zero warnings** |
| Manifest / CSP | ✅ `permissions: ["storage"]` only; CSP exact; no host_permissions, content_scripts, web_accessible_resources, externally_connectable |
| Module inventory | 79 source modules. **Zero STUBs** — no TODO or placeholder-throw anywhere |

**Progress:** Phase 1 **117/123 (95%)** · Phase 2 (web) 0/17 · Phase 3 (mobile) 0/16 · Token track 0/11.

**Branch:** `docs/adr-021-slh-dsa-onchain`, **12+ commits ahead of `main`**, not pushed.
⚠️ The release zip was built from this branch — merge before uploading, or `main` won't contain the
shipped code.

### 🔒 Security guardrails — spot-checked, no BLOCKER

| Guardrail | Verdict |
|---|---|
| Key material worker-only | ✅ Only `worker/crypto.worker.ts` imports `@qnovaa/core/crypto`. ESLint enforces; `e2e/boundary.spec.ts` proves the popup bundle has no curve constants, no BIP-39 wordlist, no WASM, no ML-DSA modulus |
| Responses secret-free | ✅ `vault/security.test.ts` sweeps every response kind with injected secrets and asserts they're stripped |
| Fresh IV per encryption | ✅ `crypto/aes.ts:30` |
| Chain allowlist in worker | ✅ `crypto.worker.ts:238`; negative tests pass |
| Simulation unbypassable | ✅ Single send path through `tx/simulate.ts` |
| Descriptor module used | ✅ No inline bit-twiddling |
| No console/eval/Math.random/innerHTML | ✅ Zero occurrences |
| Test mnemonic hygiene | ✅ Only the standard vector |
| Unjustified `any` cast | ⚠️ **1 open** — `descriptor/descriptor.ts:62` (see §5) |

---

## 4. What's left — nothing on this list is a code feature

**Store critical path:**

1. **1.7.5 red-team hour** (S, ~1 hr) — run `SECURITY.md` §5b, record the SHA. *The single most
   important item.* A **public** listing was chosen while mainnet is reachable by opt-in
2. Verify `https://qnovaa.com/privacy` returns **200** (S) — hard store rejection without it
3. Screenshots, ≥1 at 1280×800 (S) — none exist. Include PQ Lab
4. Data-usage certification (S) — 🔒 **cannot** claim "does not collect user data"; the history proxy
   receives address + IP by default
5. Deploy `history-proxy/` + set `VITE_HISTORY_PROXY_URL` (M) — incoming history is dead until then
6. Set `VITE_SENTRY_DSN` + `VITE_FEEDBACK_URL` (S)
7. Create `privacy@qnovaa.com` (S) — the policy publishes it

**Integrity cleanup, all Small:** fix `descriptor.ts:62` + widen `security-gate.mjs`; tick or
re-scope 1.9.4; remove 4 dead items; write the ADR for the L1 drop and release `0x1x` in
`architecture.md:167`; pin `@types/qrcode`; merge to `main`.

**Verification owed (founder, needs a faucet + a real Etherscan key — one session):** 1.3 Touch ID
matrix on real hardware · 1.5.3 real testnet send · 1.5.7.5 real-key history check.

**Blocked on an external unknown:** 1.9.2 — SLH-DSA on-chain. Two ordered checks, neither answered:
(1) does the poqeth verifier accept **final FIPS-205** signatures or only round-3 SPHINCS+ (they are
**not** byte-compatible — a KAT settles it cheaply and kills the step if it fails); then (2) gas for
a ~7.8 KB signature. 1.9.3 is blocked behind it.

---

## 5. Traps — each of these has already bitten once

**Read this section before writing code. Every item is a real incident, not a hypothetical.**

1. **`tx/sign.ts:28` collapses the bundle to `bundle[0]`** and passes it to `ethers.Signature.from`,
   which takes 64/65 bytes. An ML-DSA signature is 2,420. **This is why a PQ-signed *account* cannot
   exist** — it would accept deposits it could never spend. PQ Lab signs a *message*, not a
   transaction, for exactly this reason. Do not "fix" it by minting a PQ account.

2. **`keyring.ts` `signerFor()` hardcodes ECDSA on purpose.** It passes a secp256k1 **private key**
   to the factory; `MlDsaSigner` expects a keygen **seed**. Both are 32 bytes, so `@noble` would
   *not* throw — it would silently produce a valid-but-wrong keypair. Non-ECDSA schemes go through
   `signerForScheme()`, which **derives** via HKDF instead of reusing a key.

3. **A structural control only covers the structures that adopt it.** `content.js` on the website
   grew a required `status` field rendered as a badge — and the one export that lacked it kept a
   false story for weeks. Worse, `Home.jsx` re-implemented a card inline, dropped the badge, and
   truncated `description` to two sentences — which deleted every honesty caveat, because caveats
   are written last.

4. **Docs drift in both directions, and "ahead of code" is the dangerous one.** `SECURITY.md`
   claimed PQ signers were excluded from store builds when they always shipped; three days later it
   described an `SlhDsaSigner` that has never existed. A threat model lists defences that **exist**.
   Before adding a row, confirm the file exists.

5. **Dead code has recurred three times** — `MlDsaSigner` was implemented-but-unreachable for weeks.
   A `no-unused-exports` lint rule is the durable fix; it does not exist yet.

6. **Grep sweeps miss what you don't think to search for.** A claim audit corrected the data file,
   reported clean, and left the homepage hero saying `walletd · sign` and `FALCON-512 · FIPS 206`.
   Search JSX, `index.html`, hooks, scripts and markdown — not just the obvious file.

7. **Tailwind classes are hyphen-prefixed.** A rename regex using `(?<![\w-])` as a boundary matches
   nothing (`bg-teal`). Over-correcting then renamed a JS **prop** into an invalid identifier.
   Colour tokens and code identifiers share a namespace in JSX.

---

## 6. Open decisions for the founder

1. **`descriptor.ts:62`** has an unjustified `as unknown as`, and `security-gate.mjs:8` matches only
   bare-`any` forms so CI cannot see it. Fix the cast, widen the gate, or both?
2. **`tx/sign.ts` bundle collapse** (§5.1) — give it its own ADR so the next person doesn't
   rediscover it by building an unspendable account?
3. **1.9.4** appears fully implemented but is unchecked. Tick it, or is something still missing?
4. **The L1 drop has no ADR** and `architecture.md:167` still reserves `0x1x` for FALCON.
5. **Public listing** was chosen while 1.7.5 is unrecorded and mainnet is opt-in reachable. Confirm,
   or run the red-team hour first?
6. **Release provenance** — merge to `main` before uploading the zip?
7. **Dead code has recurred three times.** Add a lint rule, or keep catching it by audit?

---

## 7. Where the truth lives

| Doc | Answers | Read it when |
|---|---|---|
| `rules.md` 🔒 | NEVER / ALWAYS — **canonical, beats everything** | always in force |
| `phases.md` | WHEN and in what order to build | before writing ANY code |
| `memory.md` | current state, decisions, known issues, session log | **first, every session** |
| `architecture.md` | HOW it's structured + 22 ADRs | structural decisions |
| `SECURITY.md` | threat model + crypto-dependency justifications | touching crypto or deps |
| `product.md` | WHO we serve, positioning, honest caveats | copy and claims |
| `prd.md` | WHAT and WHY for the MVP | scoping a feature |
| `RELEASE.md` | cut / package / upload runbook | shipping |
| `progress-report.md` | the full 2026-08-03 audit with evidence | verifying any claim here |

**Precedence when they disagree: `rules.md` 🔒 > `phases.md` order > `prd.md` detail.**

The website (`../qnovaa-site`) has a parallel set — `site-rules.md`, `site-phases.md`,
`site-memory.md`. 🔒 The wallet docs outrank them: the site describes a product it does not build,
so when they disagree about what the product does, **the product wins**.

---

## 8. Working agreement

- Read `memory.md` §0 then `phases.md` before coding. Build **only** the first unchecked task
- Restate (≤1 paragraph) which task you're building and its 🔒 constraints first
- One task per commit, tagged with the task ID. Tick the box in the same commit
- Never delete or weaken a security test to make new code pass. If a security test fails, the new
  code is wrong until proven otherwise
- 🧑‍💻 Commit under the founder's identity only. **No AI co-author trailer.** The founder pushes,
  not the assistant
- Anything involving real funds, mainnet, or key export needs explicit founder confirmation in the
  current session, regardless of what older context says
- When uncertain: do the more restrictive thing, then flag it
