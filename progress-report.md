---
title: Progress Report — Audited
type: audit
status: point-in-time
phase: "1.9"
updated: 2026-08-03
tags: [qnovaa, audit, progress]
---

# QNovaa — Audited Progress Report

**Audit date:** 2026-08-03 · **Repo:** `qnovaa` (wallet) · **Branch:** `docs/adr-021-slh-dsa-onchain`
**Head:** `6ca1836` (2026-07-31) · **12 commits ahead of `main`**, 4 files uncommitted

Every claim below is backed by a file path, a test name, or captured command output, or is marked
`UNVERIFIED`. Checkbox states in `phases.md` were treated as claims to be tested, not as facts.

---

## 1. Executive summary

- **Phase 1: 117/123 boxes checked (95%).** Verified: the code behind them builds, typechecks, lints
  clean, and passes 358 unit + 53 e2e tests. Phase 2 (web) 0/17, Phase 3 (mobile) 0/16, Token track 0/11.
- **Health: green on engineering, blocked on human tasks.** Of the 6 unchecked Phase 1 items, 3 are
  founder-manual, 2 are blocked on an external unknown, and 1 is stale bookkeeping.
- **No 🔒 BLOCKER found.** Crypto boundary, manifest, CSP, IV freshness, descriptor usage, mnemonic
  hygiene, and the console/eval/`Math.random`/`innerHTML` gates are all clean.
- ~~**Risk 1 — `SECURITY.md:164` documents a component that does not exist.**~~ ✅ **FIXED
  2026-08-03** — the SLH-DSA row now reads ⬜ NOT BUILT with the reason, and the params block
  separates "in use" from "for the unbuilt 0x02 path". A correction notice records the direction
  of the error.
- **Risk 2 — one unjustified `as unknown as`** at `descriptor/descriptor.ts:62`, which the CI
  grep-gate structurally cannot catch (`security-gate.mjs:8` matches only bare-`any` forms).
- **Risk 3 — release provenance.** `release/qnovaa-0.1.0.zip` was built from a branch that is not
  merged to `main`. Upload it today and `main` will not contain the shipped code.
- **Single most important next action:** run the **1.7.5 red-team hour** and record the SHA. It is
  the only unchecked item whose absence has a downside measured in user funds, and a public listing
  was chosen while mainnet is reachable by opt-in.

---

## 2. Environment & build health

| Check | Command | Result |
|---|---|---|
| Clean install | `pnpm install --frozen-lockfile` | ✅ succeeds, lockfile honoured |
| Build | `pnpm build` | ✅ core + extension, "✓ built in 133ms" |
| Typecheck | `pnpm typecheck` | ✅ both packages, zero errors |
| Lint | `pnpm lint` | ✅ zero output at `--max-warnings 0` |
| Unit tests | `pnpm test` | ✅ **358 passed** — 217 core (20 files) + 141 extension (16 files). 0 failed, 0 skipped |
| E2E | `pnpm e2e` | ✅ **53 passed** (1.7m), 1 worker, 0 flaky |
| Security gate | `pnpm gate` | ✅ "no forbidden patterns in source" |
| Release packager | `pnpm release:package` | ✅ `release/qnovaa-0.1.0.zip` (252.6 kB), **zero warnings** |
| Version coherence | manifest vs package.json | ✅ both `0.1.0` |

**Test suite inventory:** 36 files. Core covers crypto, kdf, keyring, vault (7 modules incl. a
dedicated `security.test.ts`), descriptor, chains, rpc, tx, history, signers, demo. Extension covers
config, telemetry (3 files incl. a boundary assertion), settings, tx, qr.

**Module inventory:** 79 source modules (34 core, 45 extension). **Zero STUBs** — no `TODO`,
`FIXME`, or placeholder-throw body exists in either `src` tree. Five DEAD items (§5.4).

**Dependency surface** — all exact-pinned except one:

| Package | Version | Notes |
|---|---|---|
| `@noble/post-quantum` | 0.6.1 | ✅ on `rules.md` §1 allowed list |
| `ethers` | 6.17.0 | ✅ allowed |
| `hash-wasm` | 4.12.0 | ✅ allowed (Argon2id) |
| `zod` | 4.4.3 | ⚠ not on the crypto list — justified at `SECURITY.md:98` as "load-bearing for security" |
| `qrcode` 1.5.4 / `jsqr` 1.4.0 | pinned | ⚠ not on the list — justified at `SECURITY.md:105` as "UI, NOT crypto" |
| `react` / `react-dom` / `zustand` | pinned | non-crypto |
| `@types/qrcode` | **`^1.5.6`** | ⚠ **the only non-exact range in the repo**, under a checked 1.7.3 "pin exact versions". Types-only, no runtime risk |

**No analytics or telemetry SDK is installed.** Four hand-written network egress paths exist —
Sentry ingest (`telemetry/report.ts:100`, disabled without a DSN), CoinGecko prices
(`popup/tx/prices.ts:18`, off by default), Etherscan history (`history/etherscan.ts`, fail-closed),
and JSON-RPC (`rpc/transport.ts`). **None is reachable from the crypto worker.**

**Manifest — fully compliant, zero deviations:**

```json
"permissions": ["storage"],
"content_security_policy": { "extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'" }
```
`host_permissions`, `content_scripts`, `web_accessible_resources`, `externally_connectable` — all
absent, as `rules.md` requires.

---

## 3. Task matrix — Phase 1

Legend: ✅ DONE (criteria verified now) · 🟡 PARTIAL · ⬜ NOT STARTED · ⚠ DRIFTED · 🔴 FALSE-DONE

### Steps 1.0 – 1.4 — scaffold through onboarding

| ID | Status | Evidence |
|---|---|---|
| 1.0.1–1.0.3 | ✅ | pnpm workspace builds; `manifest.json` verified byte-exact against `rules.md` (§2 above) |
| 1.1.1–1.1.3 | ✅ | `vault/protocol.ts` zod union; `session.test.ts`, `zeroize.test.ts` pass; idle-lock verified in `session.ts` |
| 1.2.1–1.2.5 | ✅ | `aes.test.ts`, `argon2.test.ts`, `envelope.test.ts`, `descriptor.test.ts`, `keyring.test.ts` all pass |
| 1.2.2.1 fresh IV | ✅ | `crypto/aes.ts:30` — `randomBytes(IV_BYTES)` inside encrypt, 96-bit |
| 1.2.3 descriptor | ✅ | 4-byte codec at `descriptor/descriptor.ts`; consumed `keyring.ts:118`, `ReceiveScreen.tsx:30` |
| 1.3.1–1.3.4 | 🟡 | Code complete; `e2e/webauthn.spec.ts` (5 specs) passes against a **virtual** authenticator. **The real-hardware Touch ID matrix has never been run** — `memory.md` §0 item 2 |
| 1.4.1–1.4.4 | ✅ | `e2e/onboarding.spec.ts` passes incl. mandatory backup quiz; `quiz.ts` + `grant.test.ts` |

### Step 1.5 — send/receive (27/28 checked)

| ID | Status | Evidence |
|---|---|---|
| 1.5.1–1.5.2 | ✅ | `rpc/failover.test.ts`; `qr/matrix.test.ts`; `e2e/receive.spec.ts` |
| 1.5.3 | 🟡 | Code + `e2e/send.spec.ts` pass. **Real testnet send never recorded** — `memory.md` §0 item 3 |
| 1.5.4–1.5.4.3 | ✅ | `tx/tokens.test.ts`, `token-balances.test.ts` |
| 1.5.5.1–1.5.5.3 | ✅ | `tx/simulate.ts` + `tx/decode.ts`; unlimited-approval warning covered in `tx.test.ts` |
| **1.5.5.4** | **✅ RE-SCOPED 2026-08-03** (was 🔴 FALSE-DONE) | Was: *"built now, **used for typed-data signing**"* — false; `TypedData.tsx` is imported by nothing. **It cannot be wired**: no typed-data signing path exists, because the dApp provider is OUT of MVP (`rules.md:154`). The component was built as specced, so the box stays checked; the wording now says "deliberately NOT wired" and new subtask **2.4.1.2** wires it when WalletConnect lands |
| 1.5.6 | ⚠ DRIFTED | Activity list works (`popup/tx/ledger.ts`, `activity.test.ts`). But `adapters/scheduler.ts:4` states its implementation "lands with the pending-tx ledger in task 1.5.6" — 1.5.6 is checked and **`Scheduler` was never implemented or imported** |
| 1.5.7–1.5.7.4 | ✅ | `history/etherscan.test.ts` (26 tests), `popup/tx/history.test.ts` |
| **1.5.7.5** | **⬜** | Founder-owed: real Etherscan key on testnet, receive tBNB, record tx hash |
| 1.5.8–1.5.11 | ✅ | `e2e/history.spec.ts` (7 specs) incl. the fail-closed regression test added 2026-07-31 |

### Step 1.6 — multi-chain balances

| ID | Status | Evidence |
|---|---|---|
| 1.6.1–1.6.5 | ✅ | `chains/registry.test.ts`; `e2e/balances.spec.ts`; ETH/Polygon sign-refusal enforced at `chains/registry.ts` `SIGN_CAPABLE` and asserted in `crypto.worker.ts:238` |

### Step 1.7 — hardening (9/10)

| ID | Status | Evidence |
|---|---|---|
| 1.7.1.1 | ✅ | ESLint boundary at `eslint.config.mjs:73`; only `crypto.worker.ts:30` imports `@qnovaa/core/crypto` |
| **1.7.1.2** | **⚠ DRIFTED** | The grep-gate exists and passes, but `scripts/security-gate.mjs:8` matches only **bare** `any` forms (`: any`, `as any`, `<any>`, `any[]`). It does not match `as unknown as`, which `rules.md` §1 also governs — so the violation at §4.9 passes CI |
| 1.7.2.1–1.7.2.3 | ✅ | `vault/security.test.ts` — extraction sweep across every response kind, fuzz generator, PQ_DEMO length negatives. `e2e/audit.spec.ts` storage snapshot |
| **1.7.3** | **⚠ DRIFTED** | `pnpm audit` + `--frozen-lockfile` in CI ✅, but "pin exact versions" is violated by `@types/qrcode: "^1.5.6"` (`apps/extension/package.json:24`) |
| 1.7.4 | ✅ | `SECURITY.md` exists, 300+ lines, with all six dependency justification blocks |
| **1.7.5** | **⬜** | **Founder-owed red-team hour. The only item blocking Step 1.7 DONE.** |

### Step 1.8 — beta distribution (9/10)

| ID | Status | Evidence |
|---|---|---|
| **1.8.1** | **⬜** | Store listing. Assets ready (`brand/store/`), privacy page written but **site not confirmed deployed**; screenshots do not exist |
| 1.8.2 | 🟡 | Code + 21 tests (`telemetry/*.test.ts`) incl. a worker-has-no-reporting-path assertion. **`VITE_SENTRY_DSN` unset**, so reporting is inert — `report.ts:122` returns `false` |
| 1.8.3 | 🟡 | Code + `e2e/about.spec.ts`. **`VITE_FEEDBACK_URL` unset**, so no link renders (by design) |
| 1.8.4 | ✅ | `version:bump` + `release:package` both verified working this audit |
| 1.8.5–1.8.5.5 | ✅ | `e2e/network.spec.ts`; mainnet confirm gate verified |

### Step 1.9 — PQ demo track (2/5)

| ID | Status | Evidence |
|---|---|---|
| 1.9.1 | ✅ | `signers/mldsa.ts` + `mldsa.test.ts` (12 tests) incl. KAT and mainnet-refusal |
| **1.9.2** | **⬜** | `SlhDsaSigner` **does not exist** — `ls packages/core/src/signers/` returns only `ecdsa.ts`, `mldsa.ts`, `registry.ts`, `signer.ts`. Blocked on two ordered checks (poqeth FIPS-205 wire compat, then gas) |
| **1.9.3** | **⬜** | Blocked by 1.9.2 |
| **1.9.4** | **⚠ STALE — appears substantially done** | The box is `[ ]`, but every guardrail it specifies is implemented and tested: chainId gate at `signers/mldsa.ts:52`, worker assertion at `crypto.worker.ts:278`, and a `PQ_DEMO` response schema pinning `chainId` to the literal `97`. Negative test passes: `mldsa.test.ts:99` *"🔒 refuses to sign for mainnet (56) and read-only chains (1, 137)"* |
| 1.9.5 | ✅ | PQ Lab reachable end-to-end. `demo/pqlab.test.ts` (10 tests) + `e2e/pqlab.spec.ts` (2 specs incl. the no-PQ-address negative) |

---

## 4. Security guardrail check (`rules.md` 🔒)

**No BLOCKER found.** One MEDIUM deviation.

| # | Guardrail | Verdict | Evidence |
|---|---|---|---|
| 4.1 | Key material only in worker context | ✅ PASS | Only `worker/crypto.worker.ts:30` imports `@qnovaa/core/crypto`. ESLint enforces (`eslint.config.mjs:73`); `e2e/boundary.spec.ts` proves the popup bundle carries no secp256k1 constants, no BIP-39 wordlist, no WASM, and no ML-DSA modulus |
| 4.2 | Protocol responses structurally secret-free | ✅ PASS | `vault/security.test.ts` sweeps every response kind with injected secret fields and asserts they are stripped. PQ_DEMO adds length-pinned negatives: a 2,560 B ML-DSA secret key fits no slot |
| 4.3 | Fresh IV per encryption | ✅ PASS | `crypto/aes.ts:30` — `randomBytes(IV_BYTES)` (96-bit) generated inside `aesGcmEncrypt`, never reused |
| 4.4 | Passphrase wrap always present | ✅ PASS | `vault/envelope.ts` + `envelope.test.ts`; ADR-010 AAD binds the wrap set so a wrap cannot be stripped |
| 4.5 | SignatureBundle is an array end-to-end | 🟡 **PASS with a documented limit** | `Signer.sign()` returns an array throughout, and `demo/pqlab.ts` produces a genuine **length-2** bundle. **But `tx/sign.ts:28,34` takes `bundle[0]` and passes it to `ethers.Signature.from`.** Not a rule violation — the interface is intact — but it is the structural reason a PQ-signed *account* cannot exist yet. See §8.3 |
| 4.6 | Chain allowlist enforced IN WORKER | ✅ PASS | `crypto.worker.ts:238` gates on `isSignCapable` before touching a key; `chains/registry.ts` `SIGN_CAPABLE = {56, 97}`. Negative tests exist and pass (`mldsa.test.ts:99`, `tx.test.ts`, `e2e/network.spec.ts`) |
| 4.7 | Simulation path unbypassable | ✅ PASS | `popup/tx/send.ts:83,118` calls `tx/simulate.ts` on the single send path; no alternate signing entry exists |
| 4.8 | Descriptor module used, no inline bit-twiddling | ✅ PASS | Only `keyring.ts:118` (encode) and `ReceiveScreen.tsx:30` (decode) touch descriptors, both via the module |
| 4.9 | No unjustified `any` casts | ⚠ **MEDIUM — 1 violation** | `descriptor/descriptor.ts:62`: `bytes as unknown as [number, number, number, number]`. `rules.md` §1 requires "a comment containing a reason AND an issue/task reference"; the only nearby comment is a one-line JSDoc that says nothing about the cast. **CI cannot catch it** — see 1.7.1.2 above |
| 4.10 | No `console.*` in core | ✅ PASS | Zero occurrences across all of `packages/core/src`, including tests |
| 4.11 | No `dangerouslySetInnerHTML` | ✅ PASS | Zero uses. The QR path renders React `<rect>` elements from the module matrix instead (`qr/AddressQr.tsx`) |
| 4.12 | No `Math.random` in crypto paths | ✅ PASS | Zero uses; all 7 hits are comments forbidding it or tests asserting its absence |
| 4.13 | No `eval` / `new Function` / remote `import()` | ✅ PASS | Zero. The 11 `import(` hits are `Keyring.import()` (a static method) or a bare-specifier dynamic import in one test |
| 4.14 | Test-fixture mnemonic hygiene | ✅ PASS | Every fixture is the standard `test test test … junk` vector. No realistic fresh mnemonic anywhere |

---

## 5. Doc-vs-reality findings

### 5.1 `SECURITY.md` documents a component that does not exist — HIGH

`SECURITY.md:164` describes, in the present tense:

> **SLH-DSA-128s, scheme `0x02`** (`SlhDsaSigner`, phases 1.9.2, ADR-021) — signed locally,
> **verified on-chain** by the poqeth SPHINCS+ verifier (MIT) on BSC testnet.

**No such file exists.** `ls packages/core/src/signers/` → `ecdsa.ts`, `mldsa.ts`, `registry.ts`,
`signer.ts`. The only two `SlhDsaSigner` references in the repo are this line and `phases.md:454`,
which correctly shows `[ ]`. The parameter table at `SECURITY.md:113-116` likewise specifies an
unbuilt component.

This is the mirror image of a bug this same file already corrected on 2026-07-31 (where A6 claimed
PQ signers were excluded from store builds when they had always shipped). **A threat-model document
describing defences that do not exist is the highest-severity doc defect available**, because it is
the file a diligence engineer opens first.

### 5.2 `memory.md` §1 carries a stale claim — MEDIUM

§1 states: *"`src/content/whitepaper.md` still carries the old claims and was NOT rewritten."*
It **was** rewritten later the same day — to v1.1, with an implementation-status section, corrected
external facts, and a regenerated PDF. §4 "Known issues" also reads "(none)", which is not true given
the items in this report. The state file the next session is instructed to read first is itself drifted.
**Corrected in this commit.**

### 5.3 `architecture.md` not updated for the L1 drop — MEDIUM

The native L1 was dropped 2026-07-31 and recorded in `product.md` §5.6, the whitepaper, and
`site-rules.md`. But `architecture.md:167` still reserves
`0x1x=FALCON family 🔮 (native L1 era only, FIPS 206 final required)`, and **no ADR records the
decision** — 22 ADRs exist, none covers it. `architecture.md` §12's own closing line says *"an
architecture change without an ADR is an undocumented change — revert it."* The scheme-space
reservation is now orphaned.

### 5.4 Dead code — five items

| Path | Kind | Note |
|---|---|---|
| `packages/core/src/adapters/scheduler.ts` | whole module | Interface only. Its header says 1.5.6 would implement it; 1.5.6 is checked and did not |
| `packages/core/src/history/index.ts` | whole module | Orphan sub-barrel; the main barrel imports the three files directly and `package.json` exports no `"./history"` |
| `apps/extension/src/popup/tx/TypedData.tsx` | whole module | Intentionally unwired per its own header — but 1.5.5.4 claims it is "used for typed-data signing" (§3, FALSE-DONE) |
| `FLAG_ENTITLEMENT` @ `descriptor.ts:37` | dead export | Defined, re-exported, never read |
| `parseVaultResponse` @ `protocol.ts:359` | dead export | Production uses `parseVaultMessage`; tests only |

**Note the trend:** an earlier audit found `MlDsaSigner` implemented-but-unreachable. That is now
fixed (traced: `registry.ts:18` → `keyring.ts:174` → `pqlab.ts:110` → `crypto/index.ts:32` →
`crypto.worker.ts:284` → `client.ts:218` → `App.tsx:184` → `PqLabScreen`). Dead code has recurred
three times in this repo; a "no unreferenced exports" lint rule would catch the class.

### 5.5 Naming and claim accuracy — CLEAN

| Check | Result |
|---|---|
| QWallet / NovaWallet in code | ✅ Zero. All 7 doc hits are the prohibition itself or a historical rename note |
| FIPS 206 draft status | ✅ Intact — `rules.md:162`, `product.md:64,268`, `SECURITY.md:207` all say DRAFT |
| liboqs disclaimer | ✅ Intact — `rules.md:161` "Not FIPS-validated"; `SECURITY.md:168,188` |

### 5.6 What the 1.9 demo track can claim TODAY

- ✅ **"ML-DSA-44 hybrid signing, verified in-wallet."** Real. `demo/pqlab.ts` signs one EIP-191
  digest with **both** ECDSA (65 B) and ML-DSA-44 (2,420 B), verifies both in-worker, returns a
  genuine length-2 bundle. Proven by `pqlab.test.ts` and `e2e/pqlab.spec.ts`. Pinned as an
  exact-match constant `PQ_LAB_CLAIM`.
- ❌ **"SLH-DSA verified on-chain."** Cannot be claimed. Not built (§5.1).
- ❌ **"ML-DSA verified on-chain."** Forbidden by ADR-021 — no public Solidity ML-DSA verifier exists.
- ❌ Any claim that PQ protects funds. Funds are ECDSA-only; PQ Lab has no address and holds nothing.

---

## 6. Non-technical status

**Beta / store readiness (1.8)**

| Item | State |
|---|---|
| Build artefact | ✅ `release/qnovaa-0.1.0.zip`, 252.6 kB, zero packager warnings |
| Icons + promo tiles | ✅ `brand/store/` — use `-white-bg` or `-purple-bg`, never `-transparent` |
| Screenshots | ⬜ **None exist.** Store requires ≥1 at 1280×800 |
| Privacy policy | 🟡 Written (`qnovaa-site/src/pages/Privacy.jsx` → `/privacy`) and pushed. **Live status UNVERIFIED** — needs `curl -sI https://qnovaa.com/privacy` → 200 |
| Data-usage certification | ⬜ Decision owed. 🔒 Cannot claim "does not collect user data" — the history proxy receives address + IP by default |
| Sentry | 🟡 Code done; `VITE_SENTRY_DSN` unset → inert. Rollout gate (crash-free ≥99.5%) unmeasurable |
| Feedback link | 🟡 Code done; `VITE_FEEDBACK_URL` has no destination |
| History proxy | ⬜ Not deployed. Hostname decided (`history.qnovaa.com`), bound in `wrangler.toml`; needs a KV namespace and a proxied DNS record |
| `privacy@qnovaa.com` | ⬜ Mailbox does not exist; the policy publishes it |

**Investor demo — recordable TODAY:** create wallet → passkey unlock → backup quiz → multi-chain
balances → send preview with simulation and approval warning → **PQ Lab producing a real 2,420-byte
ML-DSA-44 signature verified in-wallet**. All of it passes e2e. **Not recordable:** anything on-chain
post-quantum, guardian recovery, messaging, staking.

**`memory.md` §4 open threads:** §4 reads "(none)" — inaccurate. Actual open threads: the three
founder-owed manual verifications, the 1.9.2 poqeth wire-compat and gas unknowns, and the five dead
modules. **Corrected in this commit.**

**Human-blocked:** 1.7.5 red-team hour · 1.3 Touch ID matrix on real hardware · 1.5.3 real testnet
send · 1.5.7.5 real-key history check · screenshots · data-usage certification · four deployment
values (`VITE_HISTORY_PROXY_URL`, `VITE_SENTRY_DSN`, `VITE_FEEDBACK_URL`, `LINKS.chromeStore`) ·
the `privacy@` mailbox.

---

## 7. What's LEFT to MVP beta — ordered

| # | Item | Effort | Blocks |
|---|---|---|---|
| 1 | **1.7.5 red-team hour**, record SHA | **S** (1 hr) | Step 1.7 DONE; the A9 risk gate |
| 2 | Verify `https://qnovaa.com/privacy` returns 200 | **S** (1 min) | Store listing — hard rejection without it |
| 3 | Screenshots ≥1 at 1280×800 (recommend 4–5, incl. PQ Lab) | **S** | Store listing |
| 4 | Data-usage certification decision | **S** | Store listing; policy-violation risk if wrong |
| 5 | Deploy `history-proxy/` + set `VITE_HISTORY_PROXY_URL` | **M** | Incoming history works at all |
| 6 | Set `VITE_SENTRY_DSN` + `VITE_FEEDBACK_URL` | **S** | Rollout gate measurability; beta feedback channel |
| 7 | Create `privacy@qnovaa.com` | **S** | A published address that bounces |
| 8 | Fix `SECURITY.md:164` — remove the `SlhDsaSigner` present-tense claim | **S** | Doc integrity (§5.1) |
| 9 | Fix `descriptor.ts:62` cast + widen `security-gate.mjs` to catch `as unknown as` | **S** | §4.9, and closes the gate gap |
| 10 | Un-check or re-scope 1.5.5.4; wire or delete `TypedData.tsx` | **S** | FALSE-DONE (§3) |
| 11 | Tick 1.9.4 (implemented) or state what remains | **S** | Stale bookkeeping |
| 12 | Delete the 5 dead items, or document why they stay | **S** | §5.4 |
| 13 | ADR for the L1 drop + fix `architecture.md:167` | **S** | §5.3 |
| 14 | Pin `@types/qrcode` exactly | **S** | 1.7.3 compliance |
| 15 | Merge branch → `main` before uploading the zip | **S** | Release provenance |
| 16 | 1.3 Touch ID matrix · 1.5.3 real send · 1.5.7.5 real-key check | **M** (one session, needs faucet + a real key) | Their DONE records |
| 17 | 1.9.2 poqeth FIPS-205 wire-compat KAT, **then** gas benchmark | **M–L**, may be infeasible | 1.9.2/1.9.3 |

**Nothing on this list is a code feature.** Items 1–7 are the store critical path; 8–15 are
integrity cleanup, each Small; 16–17 are verification and research.

---

## 8. Deviations & decisions needed from the founder

1. **`SECURITY.md:164` claims `SlhDsaSigner` exists and verifies on-chain. It does not.** Remove the
   claim, or mark it explicitly as design-not-built? *(Recommend: remove — it is a threat-model doc.)*
2. **1.5.5.4 is checked but `TypedData.tsx` is dead.** Wire it into the signing flow, delete it, or
   un-check the box and re-scope it to "component built, not yet wired"?
3. **`tx/sign.ts:28` collapses the bundle to `bundle[0]`.** This is why a PQ *account* cannot exist —
   a 2,420-byte signature cannot be serialised into an EVM transaction. Should this constraint get
   its own ADR so the next person does not rediscover it by building an unspendable account?
4. **1.9.4 appears implemented but unchecked.** Tick it, or is something specific still missing?
5. **The L1 drop has no ADR** and `architecture.md:167` still reserves `0x1x` for FALCON. Write
   ADR-023 and release the scheme space?
6. **Public listing vs. the open risk ledger.** Public was chosen while mainnet is reachable by
   opt-in and 1.7.5 is unrecorded. Confirm this is deliberate, or run 1.7.5 first?
7. **Release provenance.** `release/qnovaa-0.1.0.zip` was built from an unmerged branch. Merge
   before upload, or accept that `main` will not contain the shipped code?
8. **Dead code has recurred three times.** Add a `no-unused-exports` lint rule, or keep catching it
   by audit?

---

## 9. Appendix — raw command output

<details><summary>git state</summary>

```
branch: docs/adr-021-slh-dsa-onchain
head:   6ca1836  2026-07-31 15:05:19 +0530  "brand: record the purple-mark / teal-UI split"
ahead of main: 12 commits
uncommitted: brand/README.md, memory.md, phases.md, product.md
```
</details>

<details><summary>build / typecheck / lint / test / e2e / gate</summary>

```
pnpm install --frozen-lockfile   → clean
pnpm build                       → packages/core: Done · apps/extension: ✓ built in 133ms
pnpm typecheck                   → packages/core: Done · apps/extension: Done
pnpm lint                        → eslint . --max-warnings 0  (no output)
pnpm test                        → core:      Test Files 20 passed (20) · Tests 217 passed (217)
                                   extension: Test Files 16 passed (16) · Tests 141 passed (141)
pnpm e2e                         → Running 53 tests using 1 worker · 53 passed (1.7m)
pnpm gate                        → 🔒 security-gate passed — no forbidden patterns in source.
pnpm release:package             → ✓ dist/ verified against the audited manifest (v0.1.0)
                                   ✓ artefact: release/qnovaa-0.1.0.zip (252.6 kB)
```
</details>

<details><summary>manifest</summary>

```
manifest_version: 3      name: QNovaa Wallet      version: 0.1.0
permissions:             ['storage']
host_permissions:        — absent —
content_scripts:         — absent —
web_accessible_resources:— absent —
externally_connectable:  — absent —
CSP: script-src 'self' 'wasm-unsafe-eval'; object-src 'none'
```
</details>

<details><summary>phases.md checkbox totals</summary>

```
Phase 1 — Chrome Extension MVP       123 boxes   117 [x]    6 [ ]
Phase 2 — Web Application             17 boxes     0 [x]   17 [ ]
Phase 3 — Mobile App                  16 boxes     0 [x]   16 [ ]
Orthogonal — Crypto Migration          0 boxes  (prose gates, not tasks)
Orthogonal — Token & Protocol         11 boxes     0 [x]   11 [ ]
Repo total                           167 boxes   117 [x]   50 [ ]

Phase 1 unchecked: 1.5.7.5 · 1.7.5 · 1.8.1 · 1.9.2 · 1.9.3 · 1.9.4
```
</details>

<details><summary>verification of the sharpest findings</summary>

```
$ ls packages/core/src/signers/
ecdsa.ts  mldsa.test.ts  mldsa.ts  registry.ts  signer.ts        ← no SLH-DSA file

$ grep -rn "SlhDsaSigner" packages apps SECURITY.md phases.md
SECURITY.md:164  … (`SlhDsaSigner`, phases 1.9.2, ADR-021) — signed locally, verified on-chain …
phases.md:454    - [ ] 1.9.2 `SlhDsaSigner` …                   ← phases is correct, SECURITY is not

$ sed -n '62p' packages/core/src/descriptor/descriptor.ts
  const [version, scheme, params, flags] = bytes as unknown as [number, number, number, number];

$ grep -rn "TypedData" apps/extension/src | grep -v "popup/tx/TypedData.tsx"
  (no output)                                                    ← DEAD

$ grep -rn "Scheduler" packages/core/src apps/extension/src | grep -v adapters/scheduler.ts
packages/core/src/index.ts:11:export type { Scheduler } …        ← re-export only, no consumer
```
</details>
