---
title: Security
type: security
status: living
phase: "1.5"
updated: 2026-07-14
tags: [qnovaa, security, threat-model, dependencies]
---

# `SECURITY.md` — threat model & cryptographic dependencies

> **Why this file exists.** [[rules]] §1 forbids *"adding a new cryptographic dependency without a
> written justification block in `SECURITY.md`"* — and [[CLAUDE]]'s doc table points here. The file
> had never been written while three crypto dependencies were already shipping. This closes that
> gap. It is also the first file [[product|product.md]] §4.2's "diligence engineer" opens.
>
> Companions: [[rules]] 🔒 canonical guardrails · [[architecture]] structure + ADRs ·
> [[phases]] build order · [[product]] why any of this matters.
>
> 🔒 **Honesty rule ([[product]] §8):** overclaiming is a fireable offence for the brand.
> Draft means draft. Testnet means testnet. Nothing below is aspirational.

---

## 1. What we are protecting

A **self-custody** wallet. There is no server, no account, and no recovery desk. The master seed
is the whole asset: whoever holds it holds the funds, and if the user loses it *and* every recovery
path, the funds are gone. We reduce that risk; we cannot eliminate it ([[product]] §9.10).

**The MVP ships ECDSA secp256k1 only.** There is **zero** post-quantum signing in this build. The
architecture is PQ-*ready* (one seed, a scheme byte, a signer registry — [[architecture]] §4);
production PQ waits on a third-party audit ([[product]] §6).

---

## 2. Threat model — what each compromise actually buys an attacker

| Attacker gets… | They CAN | They CANNOT |
|---|---|---|
| **chrome.storage dump** (stolen laptop, exfiltrated profile) | read the `VaultEnvelope` ciphertext, the passkey `credentialId`, the public `prfSalt`, and Argon2 params | decrypt anything — they need the passphrase (Argon2id) **or** the authenticator (WebAuthn PRF) |
| **The popup / a page-level XSS** | ask the user to approve things; read public state (addresses, balances); *and* — honestly — derive the KEK from a PRF handle the user has just unlocked with, then open the envelope | do this **without** the user completing an unlock |
| **The background service worker** | see pending-tx metadata and network prefs | touch key material — it never receives any ([[architecture]] §2) |
| **The crypto worker** | everything — game over | — this is why nothing else may cross into it, and why it has **no network client at all** (ADR-014: a compromised vault has nowhere to send the keys) |
| **A public RPC endpoint** | learn our IP and which addresses we ask about | learn anything else — we send one header, no cookies, no API key, no client id (ADR-015) |
| **A quantum computer, later** | break ECDSA and derive private keys from *exposed public keys* — i.e. any address that has ever sent a transaction | — nothing in this build defends against this. The defence is the migration path, not the signature. |

### 🔒 Three limits we state plainly rather than bury

1. **PRF protects at-rest, not against a compromised popup.** WebAuthn is a DOM API, so the PRF
   output *must* materialise on the main thread. We import it to a non-extractable `CryptoKey` and
   wipe the raw bytes (ADR-009), so no raw secret ever enters a message frame, a log, or storage.
   But popup-level code still *holds that handle* and can derive the KEK with it. PRF's real value
   is against an **offline** attacker: a stolen disk is worthless without the authenticator and a
   user-verification gesture. The passphrase path has the identical property. Saying more would be
   dishonest.
2. **JS zeroization is best-effort.** `arr.fill(0)` cannot beat a copying GC, and strings are
   immutable — `Keyring.phrase` cannot be wiped. The worker boundary **reduces** exposure; it does
   not erase it ([[product]] §9.8).
3. **A compromised UI can still ask the user to approve bad things.** Simulation and plain-language
   previews are mitigation, not immunity ([[product]] §9.9).

---

## 3. Cryptographic dependencies — the justification blocks [[rules]] §1 requires

Allowed crypto sources are **exhaustive**. Anything not listed here is banned until it appears here.

### WebCrypto (platform)
- **Used for:** AES-256-GCM (envelope), HKDF-SHA256 (all derivation), `crypto.getRandomValues`.
- **Why:** it is the browser's own audited implementation. Nothing to vendor, nothing to trust.
- **Audit status:** platform-maintained.
- 🔒 Load-bearing property: WebCrypto **forbids** an extractable HKDF key. `importKey(…, 'HKDF',
  true, …)` throws `SyntaxError`; `exportKey` throws `NotSupportedError`. ADR-009's PRF handoff is
  safe *by construction*, not by convention. Verified empirically.

### `ethers` — pinned **6.17.0**
- **Used for:** BIP-39 (mnemonic + wordlist), BIP-32/44 (HD derivation, `m/44'/60'/0'/0/i`),
  secp256k1 signing (`SigningKey`), EIP-55 checksums, ABI coding.
- **Why:** ADR-004 — one dependency for the whole classical stack instead of four. Minimising the
  crypto dependency surface directly shrinks the audit scope we will pay for.
- **Audit status:** the most widely used EVM library in production; not independently audited *for
  us*. It is in scope for the crypto Phase 1 audit ([[product]] §6).
- 🔒 Confined to the crypto worker. A bundle assertion (`e2e/boundary.spec.ts`) proves the popup
  artefact contains **no** secp256k1 constants and **no** BIP-39 wordlist.

### `hash-wasm` — pinned **4.12.0**
- **Used for:** Argon2id, deriving the passphrase KEK.
- **Why:** WebCrypto has no Argon2. PBKDF2 is the only built-in alternative and is far weaker
  against GPU/ASIC attack — the wrong trade when a passphrase is a permanent recovery path.
- **Params:** m=64 MiB, t=3, p=1 (`ARGON2_DEFAULT`). 🔒 A deliberately weak `ARGON2_TEST` profile
  exists for tests; [[rules]] §1 forbids weakening the real one "to make tests faster".
- **Audit status:** not independently audited. WASM, which is why the CSP carries
  `wasm-unsafe-eval` — the **only** CSP relaxation, present since day one (decision F).

### `zod` — pinned **4.4.3**
- **Used for:** runtime validation of every popup ⇄ worker protocol frame, both directions.
- **Why:** not a cryptographic primitive, but it is **load-bearing for security**: it is what makes
  a malformed frame a typed error instead of a crash, and what makes the PRF slot structurally
  refuse raw bytes (`z.instanceof(CryptoKey)` — ADR-009).
- **Audit status:** widely used; validation library, no key material.

### `qrcode` — pinned **1.5.4** · `jsqr` — pinned **1.4.0** (dev-only) — UI, NOT crypto
- **Used for:** rendering a wallet ADDRESS as a QR code on the receive screen (task 1.5.2). `jsqr`
  is dev-only, used solely to prove `decode(encode(address)) === address` in a unit test.
- **Why:** a QR is expected UX for receiving; the round-trip test is why a decoder earns a place —
  🔒 a silently-wrong QR sends funds into a black hole, so correctness is tested, not eyeballed.
- 🔒 **Not cryptographic and no key material.** The QR encodes a PUBLIC address; it runs on the main
  thread and never enters the worker. We use ONLY `qrcode.create()`'s module matrix (rendered as
  React `<rect>`s), never its SVG/PNG string paths — so `dangerouslySetInnerHTML` stays out of the
  codebase (rules.md §1) and qrcode's `yargs` (CLI) + `pngjs` (PNG) dependencies are never reached.
  A bundle assertion (`e2e/boundary.spec.ts`) proves both are tree-shaken out of what ships.
- **Audit status:** widely used; no independent audit. Acceptable because it touches no secret and
  its output is verified by the round-trip test.

### ⚠️ Curated token addresses (task 1.5.4) — FOUNDER MUST VERIFY BEFORE MAINNET
`core/tx/tokens.ts` ships a per-chain curated list. 🔒 Testnet (97) is EMPTY — no invented
addresses; testnet tokens are added by address with an on-chain symbol/decimals fetch + user
confirm. Mainnet (56) ships QNC (from product.md §7.5) + USDT/USDC/BUSD at their canonical BSC
addresses (all 18-decimal on BSC). These MUST be independently verified against BscScan before any
mainnet build — a wrong token address is a fund-loss bug. Custom tokens read decimals from chain,
never assumed.

### 🔮 `@noble/post-quantum` — NOT SHIPPED
Reserved for the **testnet-only** investor demo (scheme `0x01`, ML-DSA-44, demo-flag builds only —
[[phases]] 1.9, ADR-007). It must never reach a mainnet chain ID. Production PQ replaces it with
liboqs-wasm **after** the third-party audit.

### Banned, permanently
- **Hand-rolled primitives.** Any of them. [[rules]] §1.
- **`Math.random()`** anywhere near crypto, tokens, or security-context IDs.
- **XMSS / LMS / any stateful signature scheme**, in any component, in any phase, forever. A
  signature counter that desynchronises on a backup restore is a key-recovery footgun, and it is
  the specific defect that makes QRL's approach unacceptable to us ([[product]] §7).

---

## 4. Standards honesty ([[product]] §9 — never contradict these)

- **FIPS 203 (ML-KEM), 204 (ML-DSA), 205 (SLH-DSA)** — final since Aug 2024. We may cite them.
- **FIPS 206 (FALCON/FN-DSA)** — **DRAFT.** Never written as "finalized", anywhere.
- **liboqs** — **not FIPS-validated**, carries a production-use disclaimer. Never "audited".
- **The PQ demo is testnet.** The only sanctioned claim is *"working hybrid PQ signing on testnet."*
- **EIP-7702 does not replace ECDSA.** Account abstraction alone does not solve quantum.
- **HNDL on-chain** = *exposed public keys* (reused addresses, spent outputs) — **not** "mempool
  archives". We correct that framing rather than repeat it.

---

## 5. Enforcement — how these claims are kept true

Not promises; tests.

- **Bundle boundary** (`e2e/boundary.spec.ts`): the popup and onboarding artefacts contain no
  secp256k1 constants, no BIP-39 wordlist, no WASM. The worker contains all three — and **no
  `eth_*` client** (ADR-014). Anchored on cryptographic constants, because minifiers mangle
  identifiers and a substring scan over base64 produces false positives.
- **Storage scan** (`e2e/webauthn.spec.ts`): every field name at rest is checked against an
  exhaustive allowlist. A new field fails the test until justified.
- **Negative tests** for each 🔒 rule the code touches: a second mnemonic reveal is refused; a
  stripped envelope wrap fails authentication; `INIT` never unlocks; the response schema strips a
  smuggled secret.
- **ESLint boundaries:** `@qnovaa/core/crypto` cannot be imported from the popup or background.

## 6. Reporting a vulnerability

Pre-beta, this is a private repository with no public disclosure channel. Before the closed beta
([[phases]] 1.8), this section must carry a real contact and a disclosure policy. **Ship-blocking
for beta.**
