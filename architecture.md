---
title: Architecture
type: technical
status: living
phase: "1.5"
updated: 2026-07-14
tags: [qnovaa, architecture, adr]
---

# QNovaa — Architecture (architecture.md)

**Version:** 1.0 · **Date:** July 2026 · **Status:** Living document — evolves with the system
**Companion docs:** `prd.md` (what/why) · `phases.md` (build order) · `rules.md` (guardrails) · `SECURITY.md` (threat model)

> **How this document evolves:** every architecture change lands here in the same PR that
> implements it, as (a) an edit to the relevant section AND (b) a new ADR in §12. Sections
> marked 🔮 are designed-but-not-built (future seams) — when built, remove the 🔮 and link the ADR.
> An AI session may propose changes to this file but must never contradict a [[rules]] 🔒 rule.

---

## 1. System overview

QNovaa is one **shared core** (`packages/core`) wrapped by thin platform shells
(extension → web → mobile). The core owns all wallet logic; shells own UI and platform plumbing.

```
┌────────────────────────────────────────────────────────────────────┐
│                        PRODUCT SHELLS                              │
│  apps/extension (MV3)     apps/web 🔮        apps/mobile 🔮        │
│  React popup + bg SW      React SPA          React Native          │
└───────────────┬────────────────┬────────────────┬─────────────────┘
                │  typed vault protocol (postMessage / JSI)          │
┌───────────────▼────────────────▼────────────────▼─────────────────┐
│                      packages/core                                 │
│  vault/ (protocol, envelope)   keyring/ (BIP-39/32/44)             │
│  signers/ (Signer registry)    descriptor/ (4-byte codec)          │
│  kdf/ (Argon2id, HKDF labels)  rpc/ (RpcProvider failover)         │
│  tx/ (build, decode, simulate) chains/ (registry, allowlist)       │
│  adapters/ (storage, scheduling — interfaces only)                 │
└────────────────────────────────────────────────────────────────────┘
```

Two orthogonal evolution axes (never conflate):
- **Product phases** (extension → web → mobile) add shells.
- **Crypto phases** (0 ECDSA → 1 hybrid → 2 PQ-preferred → 3 PQ-only) advance the core and
  propagate to every shell at once.

---

## 2. Execution contexts & trust boundaries (extension)

The extension runs in three contexts with strictly one-way trust:

```
┌─────────────────────────  Chrome  ─────────────────────────────┐
│                                                                │
│  ┌─ Popup (React) ──────────────┐   spawns   ┌─ Crypto Worker ─┐
│  │ UI, routing, zustand store   │───────────▶│  THE VAULT      │
│  │ PUBLIC data only             │◀───────────│ keys, KDF,      │
│  │ zero secrets, ever           │  typed     │ signing, lock   │
│  └───────────┬──────────────────┘  protocol  └─────────────────┘
│              │ runtime messages (non-secret)                    │
│  ┌───────────▼──────────────────┐                               │
│  │ Background service worker    │   chrome.storage.local        │
│  │ router, nonce/pending ledger,│   (VaultEnvelope ciphertext   │
│  │ alarms, network selection    │    + public metadata only)    │
│  └──────────────────────────────┘                               │
└────────────────────────────────────────────────────────────────┘
```

Key decisions locked into this shape (see ADR-001, ADR-002):
- **The crypto worker is spawned by the POPUP, not the service worker.** MV3 service workers
  are killed after ~30s idle and cannot reliably own Web Workers. Popup closes → worker dies
  → keys evaporate. This is a security feature and the basis of the session model.
- **The background SW never receives key material** — structurally: vault protocol response
  types cannot carry secret bytes (enforced by types + runtime zod validation + tests).
- **Trust direction:** worker trusts nothing it receives (validates every frame); popup
  trusts worker responses; background SW is a dumb router + public-state keeper.

### 2.1 What compromise of each context yields (summary; full model in [[SECURITY]])
| Compromised context | Attacker gets | Does NOT get |
|---|---|---|
| Popup renderer (XSS-class) | can request signatures user would see prompts for; addresses, balances | raw keys/seed (worker boundary) — but this is the worst case; CSP + no-inline exists to prevent it |
| Background SW | pending-tx metadata, network prefs | key material, signing capability |
| chrome.storage dump | VaultEnvelope ciphertext | plaintext (AES-256-GCM + Argon2id/PRF-wrapped key) |
| Crypto worker | everything — game over | — (this is why nothing else may cross into it) |

---

## 3. The vault

### 3.1 VaultEnvelope v1 (the at-rest format — cross-product compatibility contract)
```
VaultEnvelope {
  v: 1,                          // format version — bump + migrate, never fork
  kdf: { alg: "argon2id", m, t, p, salt },   // params stored for future tuning
  wraps: [                        // one or more wrapped copies of the SAME vault secret
    { kind: "prf",  credentialId, prfSalt, iv, wrappedKey },  // WebAuthn PRF → HKDF → KEK
    { kind: "pass", iv, wrappedKey }               // Argon2id(passphrase) → KEK (always present)
  ],
  iv,                            // 96-bit, fresh per encryption
  aad: { v, descriptorSet },     // stored shape; see AAD DERIVATION below
  ct                             // AES-256-GCM ciphertext of the keyring payload
}
```
- The keyring payload (inside `ct`): master seed + account descriptors + metadata.
- Each wrap carries its OWN fresh IV. `credentialId` and `prfSalt` are PUBLIC — the salt is a
  domain separator for the PRF evaluation, not a secret. 🔒 `prfSalt` must stay STABLE for the
  life of the wrap: regenerating it derives a different KEK and bricks the wrap.
- **AAD derivation (ADR-010):** the AAD is computed as
  `{v, descriptorSet, wraps: [{kind, credentialId?, prfSalt?}]}` — i.e. it binds the WRAP SET, not
  merely the stored `aad` field. Stripping or swapping a wrap therefore fails the outer GCM tag.
  The stored `aad` field shape is unchanged.
- 🔒 Rules: fresh IV always; passphrase wrap ALWAYS exists (PRF is additive, not a replacement) —
  enforced in code, `sealVault` throws otherwise; the same envelope must restore across
  extension/web/mobile (CI-tested from Phase 2 on).

### 3.2 Unlock flows
```
PRF path:    passkey tap → prf output → HKDF(qnovaa/v1/prf-kek) → KEK → unwrap vault key
Fallback:    passkey tap (gate) → passphrase → Argon2id → KEK → unwrap vault key
Then:        vault key decrypts envelope → keyring lives in worker memory only
Lock:        idle timer (5 min default) | popup close | explicit LOCK → zeroize + drop
```

### 3.3 Vault protocol (popup ⇄ worker)
- Discriminated-union request/response types in `core/vault/protocol.ts`; every frame has
  `id` + timeout; zod-validated on both sides.
- Responses carry **no secrets** — permitted payloads are public: `address`, `descriptor`, the
  ciphertext `envelope`, `signatureBundle`, `publicKey`.
- ⚠️ **ONE audited exception: `MNEMONIC { words }` (ADR-012).** A recovery phrase the user can write
  down must, by definition, reach the main thread. It is single-use, refused once backup is
  verified, never opened for an unlocked/imported wallet, and fails closed
  (`core/vault/grant.ts` + 9 negative tests). 🔒 Do not add a second one.
- ⚠️ **Requests are NOT JSON-serializable** — `UNLOCK`/`GENERATE` can carry a `CryptoKey` handle
  (ADR-009). Never log, persist, or replay a request frame.
- Adding a message type = new union member + schema + handler + negative test (attempt to
  smuggle secrets through it must fail).

---

## 4. Key derivation & the crypto-agile account model

### 4.1 Derivation tree (all HKDF, domain-separated; labels are a central registry)
```
entropy (CSPRNG) → BIP-39 mnemonic → master seed
  ├─ HKDF "qnovaa/v1/vault-key"                    → vault encryption key
  └─ per scheme, per account:
     HKDF "qnovaa/v1/scheme/0x00/account/{i}"      → ECDSA key (via BIP-32/44 m/44'/60'/0'/0/i)
     HKDF "qnovaa/v1/scheme/0x01/account/{i}" 🔮   → ML-DSA keypair seed (crypto Phase 1)
     HKDF "qnovaa/v1/scheme/0x02/account/{i}" 🔮   → SLH-DSA backup-auth seed
```
- One master seed → every scheme's keys, deterministically. A user's single backup restores
  classical AND future PQ accounts.
- Label format is versioned; swap to HKDF-SHAKE256 in v2 is mechanical (new label prefix
  `qnovaa/v2/…`, old accounts keep v1 labels — no migration).

### 4.2 Account descriptor (4 bytes, stored + returned with every address)
```
[ version:1 ][ scheme:1 ][ params:1 ][ flags:1 ]
  0x01         0x00=ECDSA-secp256k1   scheme-     bit0: entitlement/premium tier
               0x01=ML-DSA-44 (demo/  specific    bit1–7: reserved
                    crypto Phase 1)
               0x02=SLH-DSA-128s 🔮
               0x03=ML-KEM-768 🔮 (messaging keypair, not a signer)
               0x04–0xff unallocated (0x1x was reserved for FALCON; RELEASED — ADR-023)
```
- New scheme = new byte value + Signer implementation + registry entry. Nothing else changes.
- The descriptor is the unit of crypto-agility: UI badges, derivation labels, signer
  dispatch, and (future) address encoding all key off it.

### 4.3 Signer abstraction (the hybrid seam)
```ts
interface Signer {
  readonly scheme: SchemeId;
  getAddress(account: AccountRef): Promise<string>;
  sign(req: SignRequest): Promise<SignatureBundle>;   // ARRAY of {scheme, bytes}
}
// registry: Map<SchemeId, SignerFactory> — dispatch by descriptor scheme byte
```
- Crypto Phase 0: bundle length 1 (ECDSA). Phase 1 🔮: an account whose descriptor demands
  hybrid gets a CompositeSigner producing [ECDSA, ML-DSA]; verification is AND, fail-closed.
- 🔒 No app code calls ethers signing directly; everything routes through the registry.

---

## 5. Transaction pipeline (one path, no bypasses)

```
UI intent → tx/build (bigint math, calldata) → tx/simulate (Level 1)
  → PREVIEW (decoded action, recipient, amount, max fee, chain badge, verdict)
  → user confirm → worker: chain allowlist check → Signer.sign() → SignatureBundle
  → rpc/broadcast → background SW pending ledger (nonce mgmt, alarms) → status → activity
```
- Simulation Level 1 = eth_call revert + reason, calldata decode (transfer/approve/
  transferFrom), unlimited-approval red warning. The pipeline exposes a `SimulationProvider`
  interface so Level 2 (debug_traceCall balance diffs) or Level 3 (external APIs) 🔮 plug in
  without touching the flow.
- Chain allowlist is enforced IN THE WORKER (BSC 56/97 sign-capable; ETH 1 / Polygon 137
  read-only) — UI hiding is convenience, the worker check is the control.
- Nonce: pending-tx ledger in background SW; `getTransactionCount('pending')` seeds it,
  local ledger prevents rapid-send collisions.

---

## 6. RPC & chains

- `RpcProvider` interface per chain with an ordered failover list (official → publicnode →
  llamarpc), health-check + rotate on error/timeout. Paid key (Alchemy/Ankr) is a config
  swap, not a code change.
- Chain registry: chainId, RPC list, native symbol, explorer URL, sign-capability flag.
- Balance service: multicall3 where deployed; polling with backoff; last-known cached
  (public data) via storage adapter.
- Privacy stance: no user-identifying headers; fiat pricing off by default (a price API
  call is an interest leak).

---

## 7. Platform adapters (how one core serves three shells)

| Concern | Interface (core) | Extension impl | Web impl 🔮 | Mobile impl 🔮 |
|---|---|---|---|---|
| Persistence | `StorageAdapter` | chrome.storage.local | IndexedDB (idb) | MMKV/SQLite |
| Scheduling | `Scheduler` | chrome.alarms | visibility-aware timers | BGTask/WorkManager |
| Vault host | Web Worker (module) | same worker bundle | JSI worklet + native wrap |
| Key wrap | PRF/passphrase KEK | same | + Secure Enclave / Keystore wrap |
| Secure display | n/a | n/a | FLAG_SECURE / screenshot obscuring |

- 🔒 Core never imports platform APIs directly (ESLint boundary rule). If a task seems to
  need it, the adapter surface is incomplete — extend the interface, don't leak.
- Mobile note (ADR pending, phases 3.0): RN has no Web Worker equivalent — the isolation
  boundary shifts to "native-wrapped vault key + transient decrypt in JSI context".
  Envelope format is unchanged.

---

## 8. Extension shell specifics

- **Manifest V3.** Permissions: `storage` only. CSP: `script-src 'self' 'wasm-unsafe-eval';
  object-src 'none'`. WASM allowance exists for hash-wasm (Argon2id) today, liboqs-wasm 🔮 later.
- **Build:** Vite + CRXJS (`manifest.json` is the explicit single source of truth — chosen
  over WXT's generation precisely so CSP/permissions are hand-auditable; ADR-003).
- **State:** zustand in popup — public data only (addresses, balances, descriptors, UI flags).
- **No content scripts / no EIP-1193 provider in MVP** (decision E). 🔮 v1.1 design sketch:
  isolated content script + injected provider talking to background SW over runtime port,
  every dApp request forced through the same preview/simulation pipeline, per-origin
  permissions store. Nothing in today's architecture blocks this.

---

## 9. Cryptographic roadmap — architectural view

| Crypto phase | Core changes | Shell changes | Gate |
|---|---|---|---|
| 0 (now) | EcdsaSigner (0x00) | — | — |
| 1 Hybrid 🔮 | MlDsaSigner (0x01, liboqs-wasm), CompositeSigner, SLH-DSA backup-auth (0x02), ERC-4337 UserOp builder in tx/ | preview shows dual sigs; 4337 account mgmt UI | **third-party audit before mainnet funds** |
| 2 PQ-preferred 🔮 | descriptor default flips; classical kept per-chain | copy changes | Phase 1 stable + gas viable (EIP-8051 watch) |
| 3 PQ-only 🔮 | ECDSA schemes disabled in registry | migration prompts | Q-Day / mandate |

- ERC-4337 is the EVM PQ vehicle: Dilithium verification happens in an account contract's
  `validateUserOp` (~4.9–8.1M gas today; precompiles would collapse this). The UserOp builder
  slots into tx/ beside the legacy builder — the preview/simulation pipeline is shared.
- Demo track (scheme 0x01 via @noble/post-quantum) exercises the exact same seams on
  testnet; production Phase 1 swaps the implementation to liboqs-wasm behind the same
  Signer interface. That swap is the proof the architecture works.
- 🔒 Permanent bans (architecture-level, not policy-level): stateful schemes (XMSS/LMS) —
  no signature-counter state exists anywhere in the design, and none may be introduced.
- 🔒 **FALCON-512 is not on this roadmap and has no phase.** Its only planned home was the native
  L1, which is dropped (ADR-023, [[product]] §5.6). It is *descheduled*, not merely unbuilt: it
  needs a **new justification** and FIPS 206 **final** before it re-enters, not simply a free slot.
  This is a scheduling fact about QNovaa — it says nothing about FALCON itself, which is a sound
  algorithm shipping in production elsewhere ([[product]] §7).

---

## 10. Testing architecture

- **Unit (Vitest, core):** KAT fixed vectors (mnemonic→addresses vs reference), envelope
  round-trip + bit-flip auth failure property tests, descriptor codec exhaustive,
  protocol schema rejection.
- **Boundary (CI):** ESLint import boundaries (crypto only from worker entry); grep gates
  (no console.log in core, no `any`); storage snapshot audit post-e2e (no secret patterns).
- **E2E (Playwright, extension loaded unpacked):** onboarding + backup quiz, testnet sends,
  simulation blocks reverting tx, approval warning path, ETH sign-refusal.
- **Negative-by-default rule:** every 🔒 rule that code touches gets a test that tries to
  violate it and asserts failure.
- 🔮 Crypto Phase 1 adds: liboqs KAT vectors (ACVP), constant-time smoke checks (dudect-style),
  4337 UserOp integration tests on testnet fork.

---

## 11. Known limitations & accepted risks (honest ledger)

1. **JS memory zeroization is best-effort** — GC may have copied buffers. Mitigation:
  minimize secret lifetime, zeroize anyway, worker death on popup close.
2. **A compromised popup renderer can request signatures** the user might approve — the
  worker boundary protects keys, not judgment. Mitigation: CSP, no third-party scripts,
  plain-language previews, approval warnings.
3. **Public RPCs see wallet addresses** (inherent to light clients). Mitigation: failover
  rotation; paid/private RPC as config later; no extra identifiers sent.
4. **MV3 SW eviction** can drop in-memory pending state. Mitigation: ledger persisted via
  adapter; alarms re-hydrate watchers.
5. **PRF availability varies** by authenticator. Mitigation: passphrase wrap always present.
6. **liboqs is not FIPS-validated** and carries a production disclaimer — why crypto Phase 1
  is audit-gated and MVP ships zero PQ on real funds.

---

## 12. Architecture Decision Records (append-only)

> Format: ID · date · status · decision · why · consequences. Never delete; supersede.

- **ADR-001 (2026-07, accepted):** Crypto worker is popup-owned, not SW-owned.
  Why: MV3 SW lifecycle (30s idle kill, no reliable Worker ownership). Consequence:
  keys die with popup → re-auth per open (pairs with ADR-002); no background signing possible (feature).
- **ADR-002 (2026-07, accepted):** Session model = re-auth per popup open (passkey tap).
  Why: security brand; PRF makes it one biometric tap; avoids session-key storage risk.
  Consequence: no persistent unlock; future change would require a new ADR + threat review.
- **ADR-003 (2026-07, accepted):** CRXJS over WXT. Why: manifest as explicit, hand-auditable
  source of truth for a security product (CSP/permissions review). Consequence: slightly
  more manual config; WXT migration possible later if maintenance flips.
- **ADR-004 (2026-07, accepted):** ethers v6 as sole BIP-39/32/44 + secp256k1 provider —
  no separate mnemonic/HD libs. Why: minimize crypto dependency surface (audit scope).
- **ADR-005 (2026-07, accepted):** SignatureBundle (array) return type from day one.
  Why: crypto Phase 1 hybrid requires multi-signature results; retrofitting a scalar→array
  change touches every call site later. Consequence: trivial overhead now, zero refactor later.
- **ADR-006 (2026-07, accepted):** 4-byte descriptor `[version|scheme|params|flags]` with
  entitlement bit in flags. Why: crypto-agility + tier gating without account migration
  (QRL's 3-byte descriptor, extended). Consequence: descriptor is a public, versioned format.
- **ADR-007 (2026-07, ~~accepted~~ **SUPERSEDED by ADR-022 + ADR-024**):** Testnet-only PQ demo via
  @noble/post-quantum, scheme 0x01, ~~demo-flag builds only~~. Why: investor proof without audit
  gate or liboqs-wasm toolchain. Consequence: claim language restricted to "working hybrid PQ
  signing on testnet".
  🔒 **What changed:** the "demo-flag builds only" clause was never implemented and is now
  explicitly rejected (ADR-022 — the demo ships in every build; the real guard is the chainId gate,
  not a build flag). The demo's *shape* — message-signing only, never an account — is ratified in
  ADR-024. The claim-language restriction survives both and still stands.
- **ADR-008 (proposed, phases 3.0):** Mobile custody = Secure Enclave/Keystore-wrapped vault
  key + transient JSI decrypt. Status: to be ratified when Phase 3 starts.
- **ADR-009 (2026-07, accepted):** WebAuthn PRF crosses the popup→worker boundary as a
  NON-EXTRACTABLE `CryptoKey`, never as raw bytes.
  Why: [[rules]] Prime Directive 1 bans PRF output on the main thread, but `navigator.credentials`
  is a DOM API with no worker equivalent — the PRF output MUST materialize in the popup. The
  conflict is resolved by minimizing what survives: the popup imports the PRF result into an
  HKDF `CryptoKey` and zeroizes the raw buffer. WebCrypto *forbids* extractable HKDF keys
  (`importKey` with `extractable=true` throws `SyntaxError`; `exportKey` throws
  `NotSupportedError`), so the handle is unexportable by construction, and `z.instanceof(CryptoKey)`
  in `protocol.ts` makes the schema *reject* a frame carrying raw bytes in that slot.
  Consequence: no raw secret ever enters a serializable frame, a log, or React state.
  🔒 LIMIT — state this honestly, do not oversell it: PRF protects against an AT-REST/offline
  attacker (stolen disk, exfiltrated `chrome.storage`), because the ciphertext is useless without
  the authenticator and a user-verification gesture. It does NOT restore the worker boundary
  against a COMPROMISED POPUP: popup-level code holds the handle, can derive the KEK with it, and
  the envelope is public. The passphrase path has the identical property. Also: `VaultRequest` is
  no longer JSON-serializable — never log, persist, or replay a request frame.
- **ADR-010 (2026-07, accepted):** The VaultEnvelope AAD binds the WRAP SET, not just
  `{version, descriptorSet}`.
  Why: without it, an attacker with storage write access could DELETE the `prf` wrap, leaving a
  valid passphrase-only envelope. The popup would silently fall back to asking for the passphrase
  — keylogger-capturable, where a passkey is not. That downgrades "attacker needs your physical
  authenticator" to "attacker needs a keylogger". Binding wrap metadata (kind + credentialId +
  prfSalt; never `wrappedKey`) into the AAD makes any strip/swap fail the outer GCM tag.
  Consequence: mutating the wrap set is a hard failure, by design. This costs nothing legitimate —
  LOSING an authenticator leaves the wrap set intact (the `prf` wrap is merely unusable), so the
  passphrase still opens the vault, exactly as decision A requires. Removing a passkey in a future
  task requires resealing `ct` (cheap: the payload is in hand while unlocked).
- **ADR-017 (2026-07, accepted):** The WORKER builds and signs the transaction; the POPUP fetches
  and broadcasts. `SIGN_TX{accountIndex, intent}` → `SIGNED{rawTx, hash}`.
  Why: `SignRequest` was a bare 32-byte digest, so the worker could not tell what chain a signature
  was for — `rules.md`'s "the worker must reject ETH/Polygon" was unenforceable theatre. The worker
  now receives a structured `TxIntent` carrying `chainId`, looks it up in the static sign-allowlist
  (`isSignCapable` — BSC 56/97 only), and refuses before touching a key. The worker still has no
  network (ADR-014): the popup does all RPC (nonce, gas, simulation, broadcast — public data). 🔒
  `SIGNED` carries only `rawTx`/`hash`, both public (a signed tx is broadcast), so it is not a new
  secret-carrying response. `SignatureBundle` stays an ARRAY (ADR-005) — hybrid ML-DSA adds an entry
  with no send-flow change. Consequence: `SIGN_TX` frames carry `bigint` (structured-clone-safe) and
  are NOT JSON-serializable — never log/replay them.
- **ADR-016 (2026-07, accepted; AMENDS ADR-001):** Onboarding runs in a FULL TAB
  (`onboarding.html`), opened by the service worker on install. The popup keeps only
  unlock → wallet.
  Why: this is a safety fix, not a layout preference. The popup closes on focus loss, which kills
  the crypto worker — and during the recovery-phrase step nothing is persisted yet (ADR-013), so
  **a stray click destroyed the wallet outright**. A tab cannot be dismissed that way. It also stops
  Chrome clipping the passkey dialog inside a 380px box (Bitwarden clients#4365 — the reason the
  popup carries a hardcoded 540px min-height), and gives the recovery-phrase screen room to be
  read — which matters more since ADR-029 made that screen 24 words.
  🔒 `chrome.tabs.create` requires NO permission — the manifest stays `["storage"]` ([[rules]] §1).
  ADR-001's reasoning is unchanged: the worker is owned by its HOST PAGE and keys die with it.
  Consequence: the flows (`CreateFlow`/`ImportFlow`) are reused verbatim; only the host changed.
- **ADR-014 (2026-07, accepted):** RPC lives on the MAIN THREAD. The crypto worker has no
  network access and must never gain any.
  Why: the worker today cannot reach the network at all, and that is a real (if initially
  accidental) security property — **a compromised worker cannot exfiltrate key material, because
  it has nowhere to send it.** Every value the RPC layer moves is public: balances, gas prices,
  nonces, receipts, and already-signed broadcast payloads. Putting a JSON-RPC client inside the
  vault would trade that property away for nothing.
  Consequence: `packages/core/src/rpc/` is imported by the popup, never by `worker/`. Enforced by
  a bundle assertion (`e2e/boundary.spec.ts`): the worker artefact must contain no `eth_*` client,
  and the popup artefact must contain no secp256k1 constants, no BIP-39 wordlist, and no WASM.
  🔒 Do not "tidy" RPC into the worker.
- **ADR-015 (2026-07, accepted):** The RPC transport is hand-written over `fetch`, not wrapped
  around a library provider.
  Why: [[phases]] 1.5.1.2 requires that no user-identifying data leaves the wallet, and that is
  only auditable if the exact bytes on the wire are visible in one small file. We send exactly one
  header (`content-type: application/json`), `credentials: 'omit'`, and a bare JSON-RPC 2.0 body —
  no API key, no client id, no wallet version, no telemetry. A public endpoint is an untrusted
  observer: it already learns our IP and the addresses we ask about; it must learn nothing more.
  A negative test asserts the header set exactly. Consequence: we own ~150 lines of transport, and
  paid/private RPC stays a config swap rather than a code change (decision D).
- **ADR-012 (2026-07, accepted, FOUNDER-APPROVED):** `MNEMONIC { words }` is the ONE response
  in the protocol permitted to carry a secret. 🔒 This is a deliberate, audited downgrade of the
  "responses are structurally incapable of carrying secrets" invariant — not an oversight.
  Why: a recovery phrase the user can WRITE DOWN must, by definition, reach the main thread.
  There is no way to display words without displaying them. [[phases]] 1.4.2.1 sanctions a
  "short-lived worker grant"; the alternative considered (render the words to an OffscreenCanvas
  in the worker and transfer an ImageBitmap) was REJECTED because it is not screen-reader
  accessible — a blind user could not read their own mnemonic, and therefore could not safely
  back up the wallet. An accessibility failure on the backup path is a fund-loss bug.
  The fence (`core/vault/grant.ts`, exhaustively negative-tested in `grant.test.ts`):
    1. SINGLE-USE — one reveal per keyring, spent BEFORE the words are released.
    2. NEVER AFTER VERIFICATION — passing the quiz permanently closes the path.
    3. NEVER FOR AN EXISTING WALLET — unlock and import start CLOSED. There is deliberately no
       "show me my seed phrase again": that is key export, and [[rules]] §4 requires explicit
       founder sign-off for anything of that shape.
    4. FAIL-CLOSED — the default state is spent.
  Consequence: the popup renders the words transiently, never storing/logging/copying them
  (copy-to-clipboard is deliberately absent). 🔒 DO NOT add a second secret-carrying response.
- **ADR-013 (2026-07, accepted):** Nothing is persisted until the backup quiz passes (1.4.2.3).
  Why: persisting on create would put a wallet on disk that the user has never written down —
  close the popup and they hold funds-capable keys with no recovery phrase. Consequence: the
  ciphertext envelope is held in popup memory (safe — it is ciphertext) until the quiz passes,
  then committed with `backupVerified: true`. Abandon onboarding and the wallet simply never
  existed. The backup quiz is graded IN THE WORKER and returns only pass/fail, so the popup can
  never be turned into a mnemonic oracle by guessing one position at a time.
- **ADR-011 (2026-07, accepted):** The no-PRF "passkey gate" (phases 1.3.3.1) is UX, not security.
  Why: the worker never sees or verifies the assertion, so it provides zero cryptographic
  protection; the real protection on that path is Argon2id(passphrase). Consequence: it is
  implemented as specified and commented as a shoulder-surf gate. Making it meaningful would
  require storing the credential public key and verifying the assertion signature IN the worker —
  deferred, and named here so it is not silently forgotten.

- **ADR-018 (2026-07, accepted):** Incoming transfer history uses the Etherscan V2 unified API, is
  OFF by default, and runs on a **user-supplied** API key. QNovaa ships none.
  Why: the activity list was outbound-only ([[phases]] 1.5.6) — `recordPending` is called solely by
  the send flow, so a user who *received* BNB saw the balance move with no row and read it as a bug
  (it happened to the founder within minutes of the first testnet transfer). Native transfers emit
  no logs, so `eth_getLogs` cannot see them: `action=txlist` is the only route to native history.
  This does **NOT** relitigate decision D, on two independent grounds: (1) an explorer indexer is
  not RPC — separate endpoint class, separate client, separate privacy profile, so `RpcProvider`
  and ADR-015's exhaustively-audited one-header transport are untouched; (2) "no API keys in client
  code" holds exactly — we ship no key, bake no `VITE_` var, add no `.env.example` line. A key the
  user pastes at runtime is user data, not client code. The privacy cost is real and strictly worse
  than A5: a public RPC learns IP + address *anonymously*, whereas an API key is an **identity** —
  it requires signup and links every query to an email. That asymmetry is exactly why the feature is
  opt-in, ships no key, and states the disclosure at the point of consent (A7); the key is stored
  plaintext as not-key-material (A8). Consequence: `packages/core/src/history/` is main-thread only
  (ADR-014) — the bundle assertion in `e2e/boundary.spec.ts` proves the worker carries neither
  `api.etherscan.io` nor `txlist`, and (per that file's own inverse-test lesson) that the popup
  does. A remote failure can never blank the local ledger: every failure path passes `remote = []`,
  so `toActivity(pending, [])` returns every local row *by construction*, not by discipline.
  **Extended by 1.5.8 (2026-07-21):** incoming BEP-20 history via `action=tokentx`, the SAME client
  and one shared request builder (only `action` differs, so the audited one-request contract cannot
  drift between the two). One deliberate asymmetry: `parseTxList` is strict (a bad native row throws
  and fails the response), but `parseTokenTxList` is **lenient** — a row's token symbol/decimals come
  from an arbitrary sender-chosen contract, so a poisoned airdrop row is skipped, never thrown, or an
  attacker could suppress a victim's whole token history with one airdrop. Token value is carried at
  the token's OWN decimals (`TokenTransferTx`, never `NATIVE_DECIMALS`); the merge keys token rows
  `hash#tokenAddress` (two tokens in one tx both show) and dedupes our own token sends to the local
  label, exactly as native does. The boundary assertion now covers `tokentx` alongside `txlist`.

- **ADR-019 (2026-07, accepted, FOUNDER-APPROVED):** The active chain is user-selected and
  persisted; testnet-default is enforced by STORAGE ABSENCE (no key ⇒ 97), not by a compile-time
  const. Mainnet requires an explicit in-UI confirmation.
  Why: [[rules]] §1, [[prd]] FR-5.3 and [[phases]] 1.8's DONE-when all require a mainnet opt-in, and
  no task ever built one — `DEFAULT_CHAIN_ID` was a hardcoded `97` with no setter, so chain 56 was
  unreachable from every screen and undisplayable even read-only. The founder sent 0.005 BNB from
  MetaMask, and the wallet showed three accurate zeros while the money sat on 56.
  🔒 The uncomfortable half, recorded because it is the load-bearing part: before this, the ONLY
  thing keeping real funds out of reach was that UI constant. `SIGN_CAPABLE = Set([56, 97])` — the
  worker would have signed a mainnet transaction on request. That inverts this codebase's own
  stated principle (`crypto.worker.ts`: "UI hiding is convenience, THIS is the boundary"), and it
  is why the new default lives in a fail-closed READ rather than in a const someone can edit: an
  absent key, a corrupt blob, and an unknown value all resolve to 97. Consequence: `readNetwork`
  must never write (`e2e/webauthn.spec.ts` asserts the exact at-rest key set, and a lazy
  default-persist would break it); `SendFlow` remounts on switch via `key={chainId}` because it
  seeds curated tokens in a `useState` initializer that never re-runs — stale mainnet token chips
  on testnet would be a wrong-address fund-loss bug ([[SECURITY]] §3); and the dashboard's
  read-only badge now keys off "is this the active chain" rather than `isSignCapable`, which was
  TRUE for 56 and would have rendered mainnet as spendable when it is not.

- **ADR-020 (2026-07, accepted, FOUNDER-APPROVED):** Incoming history is **ON by default** via a
  QNovaa-hosted **proxy** (a stateless Cloudflare Worker, `history-proxy/`) that holds one shared
  Etherscan V2 key server-side. A user's **own** key stays supported as an optional override.
  **This reverses ADR-018's off-by-default + user-key-required posture** — recorded here, not hidden.
  Why: ADR-018 made incoming history correct but not *usable* — shipping to normal users, nobody
  registers on Etherscan and pastes a key, so "money arrived but Activity is empty" persists for
  everyone. Etherscan V2 already serves all four chains from one endpoint with one key, so a
  ~50-line proxy that injects the key server-side makes receives just work with zero setup. **No DB,
  no indexer** — those only matter past Etherscan's free tier (100k/day; swap to a paid key, no code
  change). The client ships only the proxy URL (`VITE_HISTORY_PROXY_URL`) — **still no key in client
  code**, so decision D's letter holds; a URL is not a secret. What changes is the *spirit* of
  ADR-018's "never phone home": by default the wallet now contacts QNovaa's proxy, which sees the
  user's address and chains. The privacy cost is bounded and disclosed: the proxy keeps **no logs**
  of addresses/IPs, is a **closed relay** (only `module=account` + `action∈{txlist,tokentx}` for
  known chains + a well-formed address; else 400 — it cannot be used as a general Etherscan key),
  and short-caches + rate-limits. Two escape hatches remain first-class: **disable** the feature
  (zero phone-home — an e2e asserts zero requests) or paste **your own key** (routes direct to
  Etherscan, never through us — an e2e asserts the `apikey` goes to `api.etherscan.io`). Implemented
  keyless via `EtherscanOptions.keyless` (empty key + proxy `baseUrl`, no `apikey` param; the
  direct-use empty-key backstop still throws). The crypto-worker boundary is untouched — history is
  main-thread only (ADR-014), and `boundary.spec.ts` still proves the worker carries no explorer
  client. Default flips to `{ enabled: true, apiKey: '' }`, but a **corrupt** settings blob still
  fails closed to OFF (fresh-user default ≠ corruption fallback) so a parse bug costs a feature,
  never privacy.

*(New ADRs append below. An architecture change without an ADR is an undocumented change — revert it.)*

- **⛔ ADR-021 (2026-07) — INVALIDATED 2026-08-03 by its own open question. See [[kat-result]].**
  The compat check it demanded came back **INCOMPATIBLE**, on three counts, any one fatal:
  (1) poqeth's SPHINCS+ verifier hashes with **`keccak256`** — 8 call sites, zero `sha256`, zero
  SHAKE — so it implements **no** standardized FIPS-205 or round-3 parameter set;
  (2) its `verify()` takes an **already-computed digest** ("we assume M is already diggest") and
  never uses the randomizer `R`, so `H_msg` — where FIPS-205's domain separator lives — is absent;
  (3) 🔒 **poqeth is NOT MIT-licensed.** The claim below is false: GitHub reports no license and
  every source file is `SPDX-License-Identifier: UNLICENSED`, i.e. all rights reserved.
  **`@noble/post-quantum` 0.6.1 was confirmed final FIPS-205** (7,856 B signature, 48 B seed, and
  the §10.2 context/domain-separator honoured), so the wallet side was never the problem.
  **Consequence:** 1.9.2 is blocked with no in-repo path; re-scope options are in [[kat-result]],
  none started. Nothing shipping changes — ML-DSA-44 stays local-verify-only (ADR-022). 🔒 The
  claim "SLH-DSA verified on-chain" may **not** be made. The original text is kept below unedited,
  as the record of a decision that was correct to make and correct to check before building.

- **ADR-021 (2026-07, accepted, FOUNDER-APPROVED):** The on-chain PQ demo verifies **SLH-DSA-128s**
  (scheme `0x02`) via the **poqeth SPHINCS+ verifier (MIT)** — **not ML-DSA**. ML-DSA-44 (`0x01`)
  remains **local-signing + local-verify only**.
  **Why:** no public Solidity ML-DSA verifier exists. poqeth (https://github.com/ruslan-ilesik/poqeth,
  the MIT reference library for on-chain PQ verification) implements W-OTS+, XMSS, SPHINCS+ and
  MAYO, and EIP-8051's ML-DSA precompile is a **Draft** with no network and no timeline. Writing our
  own would need a **SHAKE-256 implementation in Solidity** (the EVM exposes Keccak-256, which is a
  *different* function), plus NTT over Z_q (q = 8380417) and hint decoding — months of
  security-critical, audit-gated work. A verifier bug that accepted invalid signatures would make
  the demo *dishonest*, which is worse than not shipping it.
  **Why SLH-DSA specifically:** FIPS-205 **final**; **stateless**, so it clears Prime Directive 4's
  XMSS-class ban (poqeth's W-OTS+ and XMSS do NOT — never use those); already reserved as scheme
  `0x02` in `descriptor.ts`, so this costs no new registry surface.
  **Consequence:** the on-chain testnet claim becomes **"SLH-DSA post-quantum signature verified
  on-chain"**. ML-DSA stays **local-verify only** until a vetted on-chain ML-DSA path exists
  (EIP-8051 shipping on BSC, or an audited verifier). 🔒 Never claim "ML-DSA verified on-chain."
  **Open (both gate 1.9.2, in this order):** (1) poqeth implements **SPHINCS+**, whose round-3
  parameter sets are **not byte-compatible** with final FIPS-205 SLH-DSA — if its verifier is the
  pre-final variant, our signatures will not verify against it and this ADR's "FIPS-205 final"
  justification does not survive contact. Confirm against a KAT first; it is cheap and it
  invalidates the step if it fails. (2) SLH-DSA-128s signatures are ~7.8 KB; on-chain verification
  gas via poqeth on BSC testnet is UNMEASURED and may prove prohibitive — if gas kills it, revisit
  (Naysayer/optimistic mode, or defer on-chain entirely).

- **ADR-022 (2026-07, accepted, FOUNDER-APPROVED):** **PQ Lab** — the ML-DSA-44 demonstration ships
  in the **public Chrome Web Store build**, always present, with **no demo-build flag**.
  **Correcting the record first:** [[phases]] 1.9.4's "demo flag excluded from beta/store builds"
  was **never implemented** — no `VITE_DEMO_HYBRID` exists outside an unchecked checkbox — and
  `signers/registry.ts:18` imports `MlDsaSigner` unconditionally, so ML-DSA has been compiled into
  the shipped crypto worker since 1.9.1 (verified: modulus `8380417` present in
  `dist/assets/crypto.worker-*.js`, absent from popup and onboarding bundles). [[SECURITY]] A6 was
  therefore factually wrong and has been rewritten. **PQ Lab adds no new bytes to the shipped
  worker — only a UI path to code that already shipped.**
  **Why no flag:** it would guard nothing (the code ships either way); it would make the *shipped*
  build the one with no e2e coverage, since CI runs Playwright against `dist/`; and two build states
  are two products. The real guard was never the flag — it is the chainId gate at `mldsa.ts:52`,
  the worker handler's assertion, and a response schema pinning the **literal** `97`.
  **What PQ Lab is:** it signs one worker-composed, **EIP-191 personal-signed** message with BOTH
  `EcdsaSigner` (0x00) and `MlDsaSigner` (0x01), returning a genuine **length-2 `SignatureBundle`**
  — the first time ADR-005's array has ever carried more than one entry, and what makes the
  sanctioned word *hybrid* true rather than decorative. Both halves are verified in-wallet. The
  ML-DSA key is derived from the **BIP-39 master seed** via `hkdf` + `accountLabel(0x01, i)`
  (`kdf/labels.ts:25`, until now zero callers) — so it survives restore-from-phrase, which is what
  makes the manifest's own claim ("your recovery phrase already covers post-quantum accounts")
  demonstrably true on screen.
  **What PQ Lab is NOT, and why that is structural:** no transaction, no account, no descriptor, no
  address, nothing persisted, and **no popup-supplied input** — the worker composes the message, so
  the feature is not a blind-signing oracle. The EIP-191 prefix means its digest can never be a
  transaction hash, so its output is structurally incapable of moving funds. 🔒 `deriveAccount()`
  stays hardcoded to `SchemeByte.Ecdsa`; `MlDsaSigner.getAddress()` throws rather than minting a
  plausible-looking address (1.10.1b); the response
  schema has **no address field**, making a PQ deposit target unrepresentable on the wire. This
  matters because `tx/sign.ts:33` collapses a bundle through `ethers.Signature.from` (64/65 bytes),
  so a 2,420-byte ML-DSA signature cannot produce a spendable transaction — a PQ *account* would
  take deposits it could never spend. That trap is the reason PQ Lab is a demonstration, not an
  account, and it stands until a vetted ERC-4337 path exists.
  **Consequence:** the sanctioned claim is **"ML-DSA-44 hybrid signing, verified in-wallet"**, pinned
  as a constant and asserted by exact match in unit and e2e tests. Store positioning is
  *quantum-ready* + *real PQ signing you can try on testnet*. 🔒 Never "quantum-proof", never
  "ML-DSA verified on-chain".
  **Accepted cost:** a public build now contains a user-reachable path into a non-FIPS-validated PQ
  library, and displaying the ECDSA half makes that account's secp256k1 public key recoverable from
  the signature. The latter is bounded — nothing is broadcast or persisted, and any sent transaction
  already exposes the same key — and it is the price of demonstrating *hybrid* rather than ML-DSA
  alone.
  **Compatibility note:** the derivation `hkdf(bip39MasterSeed, accountLabel(0x01, i), 32)` is now a
  compatibility contract. Changing it changes every previously-displayed PQ public key. Cheap to
  change today (no funds, no address, no persistence); the `qnovaa/v1/` label prefix versions it.

- **ADR-023 (2026-08, accepted, records a FOUNDER DECISION of 2026-07-31):** The **native
  post-quantum L1 is dropped**, and **FALCON-512 is descheduled** with it. The `0x1x` descriptor
  range reserved for the FALCON family is **released**.
  **Why this ADR exists at all:** the decision was made on 2026-07-31 and propagated to [[product]]
  §5.6, [[phases]], the marketing site and the whitepaper — but **never to `architecture.md`**,
  which went on reserving `0x1x` "for the native L1 era". The audit found the drift. An
  architecture change without an ADR is an undocumented change; this closes that gap rather than
  making a new decision. The reasoning is the founder's, recorded in [[product]] §5.6: QNovaa is a
  wallet, not a chain, and building a chain would have split a solo-founder team across two
  products with no shared users.
  **Why FALCON goes with it:** FALCON-512's only assigned job in the algorithm-to-job map was
  *native L1 signing*. EVM PQ signing is ML-DSA-44 via ERC-4337 (§9), backup auth is SLH-DSA-128s,
  messaging is ML-KEM-768. Removing the L1 leaves FALCON with **no job** — so it is not "pending
  FIPS 206", it is **out of scope**. 🔒 Re-entry requires a new justification AND FIPS 206 final,
  in that order. A finalized FIPS 206 alone is not a reason to build something we have no use for.
  **On releasing `0x1x`:** the range was **never reserved in code** — `descriptor.ts` defines
  exactly four scheme bytes (`0x00`–`0x03`) and `descriptor.test.ts` locks those four. The
  reservation existed only in this document. Releasing it is therefore a **documentation
  correction with no wire-format consequence**: nothing to migrate, no compatibility risk, no
  deployed descriptor affected.
  **Consequence:** [[product]] §5.5's free-tier line and §8's revenue line both lose their "(LT)
  L1" clause; [[prd]] §7 loses "FALCON-512 only with the future native L1". The marketing site and
  whitepaper lose FALCON as a QNovaa capability. QNC's gas/staking-asset story narrows to the
  guardian network.
  **🔒 What this does NOT license deleting** — these are facts and guardrails, not claims, and
  every one of them stays: that **FIPS 206 (FALCON/FN-DSA) is still a DRAFT**; that **Algorand has
  run FALCON in State Proofs on mainnet since 2022** (their achievement, never ours); the
  forbidden-terms lists in [[rules]] §3 and `site-rules.md`; and the historical record of the drop
  itself. Deleting a true statement about the outside world while removing our own dropped claim
  would trade one integrity defect for another. The sweep that accompanies this ADR classified
  every hit before touching it.

- **ADR-024 (2026-08, accepted):** `signIntent` **deliberately collapses a `SignatureBundle` to
  `bundle[0]`**, and therefore **a post-quantum ACCOUNT must never exist**. PQ signing is confined
  to *messages* (PQ Lab, ADR-022). Together with ADR-022 this supersedes ADR-007.
  **Why the collapse exists:** `tx/sign.ts:34` assigns `tx.signature = Signature.from(hexlify(
  first.bytes))`. `ethers.Signature` is a secp256k1 r‖s‖v value — 64/65 bytes, structurally. A
  legacy/EIP-1559 EOA transaction has exactly one signature field and no room for a second. So the
  collapse is not a shortcut to be generalised later; it is what an EOA transaction *is*. Extra
  bundle entries have no EOA carrier and attach to an ERC-4337 UserOp instead — a different path,
  in crypto Phase 1 (§9).
  **The consequence that matters, and why it is a FUND-LOSS trap:** if `deriveAccount()` ever
  minted an account with scheme `0x01`, that account would have a real address, could receive
  deposits, and could **never spend them** — a 2,420-byte ML-DSA signature cannot pass through
  `Signature.from`. The wallet would take custody of funds it is structurally incapable of moving.
  This is worse than a crash: it fails silently, on the receive path, and is unrecoverable.
  **How it is prevented — structurally, not by validation:** `deriveAccount(index)` takes **no
  scheme parameter**; the byte is a hardcoded `SchemeByte.Ecdsa` literal. There is no API through
  which a caller can attempt a PQ account, so there is no rejection branch, no error message, and
  nothing to bypass. `signerForScheme()` — the only scheme-taking method — returns a signer and
  mints **no descriptor and no address**. The PQ Lab response schema has **no address field**,
  making a PQ deposit target unrepresentable on the wire.
  🔒 **This is why the guard test is an INVARIANT, not a rejection test.** `keyring.pq-account-ban.
  test.ts` asserts that the ECDSA-only property *holds*, and that `signerForScheme` mints no
  account — because asserting "the wallet rejects a PQ account" would test a branch that does not
  exist, and would silently stop testing anything the moment the surface widened. Do not "improve"
  it into a `expect(...).toThrow()`. If a future task genuinely needs multi-scheme accounts, the
  4337 path must land FIRST — the ban is downstream of the collapse, and lifting it before then
  reintroduces the trap.
  **Consequence:** PQ Lab signs an EIP-191 personal-signed message, whose digest can never be a
  transaction hash (ADR-022). That is not a limitation of the demo — it is the demo's safety
  property. 🔒 `MlDsaSigner.getAddress()` **throws** (task 1.10.1b) — it is not merely uncalled, it
  cannot be called. It previously returned the EIP-55 checksum of `keccak256(publicKey)`: a string
  indistinguishable from a fundable BSC address, for which no spending key can exist. That is this
  ADR's trap in miniature, and it sat one call site away. The PQ account address comes from the
  ERC-4337 contract (ADR-026), never from a hash of a public key.

- **ADR-025 (2026-08, accepted, FOUNDER DECISION):** The **on-chain post-quantum verification leg
  is dropped**. [[phases]] 1.9.2 and 1.9.3 are closed as **DROPPED**, not deferred. QNovaa's
  post-quantum story is **PQ Lab**: real ML-DSA-44 signing, verified **in-wallet**, end of claim.
  **Why:** ADR-021's premise did not survive its own open question. The poqeth verifier it depended
  on is `keccak256`-instantiated (so it implements no standardized parameter set), skips `H_msg`
  entirely, and is **not MIT-licensed** — see [[kat-result]]. The alternatives were: wait on
  EIP-8051 (Draft, no network, no timeline — unschedulable), or write our own FIPS-205 Solidity
  verifier (months, audit-gated, and a verifier bug that accepted invalid signatures would make the
  demo *dishonest*, which is worse than not shipping it). ADR-021 already rejected that last
  reasoning for ML-DSA; it applies unchanged to SLH-DSA.
  **What this costs:** one demo we never shipped. Nothing is removed from the product, because the
  on-chain leg never existed — it was a plan, and this closes the plan rather than leaving it
  open as permanent debt that quietly reads as "coming soon".
  **What survives, and it is the stronger claim anyway:** 🔒 **"ML-DSA-44 hybrid signing, verified
  in-wallet"** — a genuine length-2 `SignatureBundle`, derived from the user's own recovery phrase,
  produced and verified on their own device, on testnet. It is true, demonstrable on screen, and
  more than most wallets can say. The narrative is *quantum-ready*, never *quantum-proof*.
  **Consequence for scheme `0x02`:** SLH-DSA-128s stays a **reserved descriptor byte with no
  implementation** and no scheduled work. There is no `SlhDsaSigner`. [[SECURITY]]'s row for it
  says ⬜ NOT BUILT and must keep saying so.
  🔒 **Claim guardrail, unchanged and now permanent for the MVP:** never "verified on-chain" for
  ANY post-quantum scheme, in any material — store listing, site, whitepaper, or deck. Reversing
  this needs a new ADR and a verifier that is both standards-conformant and licensed.
  ⚠️ **Amended 2026-08-04 — one sentence above was over-broad.** This ADR reached its verdict by
  evaluating **poqeth only**, then wrote the conclusion as though no viable verifier existed
  anywhere. A same-day evaluation of **ZKNOX ETHDILITHIUM** ([[zknox-eval]]) found the opposite:
  MIT-licensed, real SHAKE (not keccak), `require(sig.length == 2420)` with a FIPS-204 §5.2 domain
  separator identical to `@noble`'s, NIST ML-DSA KAT passing, already deployed on Sepolia for the
  Ethereum Foundation's Kohaku — with a hybrid ECDSA+ML-DSA account factory. Gas measured at 8.1M
  against a 100,195,405 BSC-testnet block limit, closing ADR-021's open question (2).
  **The DECISION here stands** — v0.1.0 ships with no on-chain PQ claim, and the claim guardrail is
  untouched. What changes is that "no verifier exists" was never true as stated; it was true of
  poqeth. 🔒 It is still **unaudited** ("DO NOT USE IN PRODUCTION"), so it can only ever serve
  **testnet** until the third-party audit. Superseding this ADR requires an on-chain cross-check of
  our own vectors first ([[zknox-eval]] "Not proven").

- **ADR-026 (2026-08, accepted, FOUNDER-APPROVED 2026-08-04):** Build the **ERC-4337
  post-quantum transaction path on BSC testnet**, using ZKNOX's **NIST-standard** ML-DSA verifier
  (`ZKNOX_dilithium`, MIT). This supersedes the **scope** of ADR-025, not its decision: v0.1.0 still
  ships with no on-chain PQ claim, and 1.9.2/1.9.3 stay closed as specified against poqeth.
  **Why now — both of ADR-021's gating questions are answered with evidence** ([[zknox-eval]]):
  (1) **Wire compat: PROVEN.** A signature from `@noble/post-quantum` `ml_dsa44` — the exact library
  `MlDsaSigner` uses — verifies against `ZKNOX_dilithium.sol` at **8,102,658 gas**, with a
  tampered-signature test rejecting, so the pass is not a verifier returning `true` unconditionally.
  (2) **Gas: MEASURED.** ~8.1M against a live BSC-testnet block limit of 100,195,405 (~8%).
  The licence gate that killed poqeth also passes: MIT in `LICENSE` *and* in every source header.
  **What this changes, precisely:** post-quantum moves from *signing messages* (PQ Lab, ADR-022) to
  **authorising transactions on testnet**. That is the first time a PQ signature will control value
  in this product, and it is why this ADR is written before any code.
  🔒 **It does NOT lift ADR-024's PQ-account ban.** ADR-024 says the 4337 path must land **first**,
  and that ordering holds. This ADR authorises the *work*; the ban lifts in its own later commit,
  only when ALL of the following are true and tested:
  (a) the verifier is deployed to BSC testnet and **pinned by address**, with a test asserting the
  pinned address — 🔒 ZKNOX ships a second verifier, `ZKNOX_ethdilithium`, which uses a cheaper
  **non-standard hash**; our signatures do **not** verify against it, and a silent swap would
  forfeit the FIPS-204 claim while still appearing to work;
  (b) a UserOp signed with ML-DSA moves real testnet value, with a BscScan link;
  (c) chainId 97 is enforced **structurally** in the core, as `mldsa.ts:52` already does — never a
  build flag or a UI setting;
  (d) the account is **deployed before its address is ever displayed as a receive target**.
  **🔒 The new fund-loss risk, and it is not the old one.** ADR-024 guarded against an account that
  can *receive but never spend*. A 4337 account can spend — but only while its factory, verifier and
  a willing bundler all exist. A **counterfactual** address (CREATE2, valid before deployment) shown
  on the receive screen is a trap of the same family: funds arrive at a contract that does not yet
  exist, and if the factory or salt is lost they are unreachable. Hence (d). Note also that
  restore-from-phrase stops being self-contained — the address depends on factory ‖ salt ‖ EntryPoint,
  none of which derive from the mnemonic, so they become part of the envelope's compatibility
  contract (§3.1) and need a version bump + migration.
  **Accepted costs, stated up front:** ~8.1M gas per verification (fine on testnet, expensive
  anywhere else); a **22,400-byte** expanded public key written once per account via SSTORE2 —
  a 17× blowup from the 1,312-byte raw key, uncomfortably close to the 24,576-byte contract size
  limit; `ExpandA` + NTT + `tr = SHAKE256(pk,64)` ported to TypeScript, since `@noble` does not
  expose them; and a parallel UserOp path (2D EntryPoint nonce, bundler RPC,
  `eth_getUserOperationReceipt`) because the EOA assumptions in `tx/`, `ledger.ts`, `simulate.ts`
  and `activity.ts` do not carry over. ⚠️ With 4337 the on-chain `tx.from` is the **bundler's** EOA,
  so `deriveDirection` would render every send as an incoming transfer from a stranger unless fixed.
  **🔒 What this does NOT license.** Mainnet: unchanged and untouched — ZKNOX states *"not audited:
  DO NOT USE IN PRODUCTION, LOSS OF FUND WILL OCCUR"*, and the third-party audit ([[prd]] §7) still
  gates any PQ path near real funds. Claim language: unchanged **until this ships and works**. When
  it does, the sanctioned claim becomes **"post-quantum transaction signing on BNB testnet, verified
  on-chain"** — and never "quantum-proof", and never anything implying mainnet funds are PQ-secured.
  **Open:** which bundler (Pimlico testnet is acceptable, §9); whether we deploy ZKNOX's verifier
  verbatim or vendor it (vendoring means we own the audit story for it); and whether the smart
  account is offered alongside the EOA or replaces it for new accounts — the latter is a much larger
  UX and restore-compatibility change and should not be assumed.

- **ADR-027 (2026-08, accepted, FOUNDER-APPROVED 2026-08-17):** **New installs default to BSC
  mainnet (56).** Testnet moves behind Settings › Advanced › "Show test networks" (default OFF);
  testnet code is NOT deleted. Existing users keep their current selection and are never silently
  moved onto a network that spends real money.
  🔒 **This deliberately reverses a standing rule** — `rules.md:72` / `CLAUDE.md:109` read
  *"Mainnet by default. Testnet is default; mainnet is an explicit user opt-in."* Both files are
  amended in the same commit as the code, and `scripts/compliance/pass4-behaviour.mjs`'s
  `P4-TESTNET` BLOCKER (asserting `DEFAULT_CHAIN_ID === 97`) is rewritten to assert the new intent
  rather than removed — a rule that stops being enforced is a rule that quietly stops being true.
  **Why the old rule no longer holds:** it was written when the wallet had no users, where a
  mis-send was pure downside. With v0.1.2 live the dominant failure inverted — a real user funds
  what they believe is their wallet, sees `0.0`, and has no way to tell they are on a network whose
  coins are worthless by construction. **The rule is replaced, not weakened:** mainnet is still
  never *entered* silently, because first run names the active network before a receive address is
  ever displayed. Consequence: the worker allowlist stays exactly `{56, 97}`, core still refuses PQ
  schemes on 56, and e2e needs a programmatic path to force testnet.

- **ADR-028 (2026-08, accepted):** **PQ Lab becomes "PQ Readiness"** — supersedes ADR-022's
  demonstration framing, not its constraints. Three sections: (1) status + a fingerprint
  `PQ-FP: xxxx xxxx xxxx xxxx` = first 8 bytes of SHA-256(ML-DSA-44 pubkey), derived in the worker
  through the existing scheme-0x01 HKDF path (`keyring.ts:170` → `:156`); (2) the existing local
  sign + verify with sizes; (3) an address-hygiene view.
  Why: the PQ key genuinely *is* already derived from the user's seed — that is a true statement
  about their wallet rather than a simulation, and "demonstration" undersold it. What is not true
  is that it protects anything today, and the copy says so in the same breath.
  🔒 **No PQ account, no PQ address, no receive path — ADR-024's ban stands.** `tx/sign.ts:34` still
  collapses the bundle to `bundle[0]`, so a scheme-0x01 account would silently sign with the wrong
  key. The fingerprint is deliberately un-address-like: no `0x`, not 40 hex, and **no copy button**,
  because the failure mode being designed against is a user pasting it somewhere as a destination.

- **ADR-029 (2026-08, accepted, FOUNDER-APPROVED 2026-08-17):** **New wallets default to 24 words
  (256-bit entropy).** Import accepts 12 and 24, checksum-validated; never below 12; entropy only
  from `crypto.getRandomValues`. `keyring.ts:70` already accepts `256` — this is a default flip,
  not new cryptography.
  Why: the master seed is the entropy ceiling for **every** key the wallet will ever derive, because
  every scheme comes from that one master through HKDF (`keyring.ts:156`) and HKDF cannot
  manufacture entropy that was never there. It is fixed at creation and can never be raised — a
  one-way door, and the only irreversible decision in v0.2. 128-bit is NIST Level 1 and remains
  quantum-acceptable; 256-bit is Level 5 at zero cryptographic cost. The real cost is human: twelve
  more words to write down, mitigated by the 3-word quiz and passkey daily auth.
  Consequences: existing 12-word wallets are NOT migrated and the `VaultEnvelope` format does not
  change — both proved by test, not asserted. Backup display and quiz re-lay out for 24; a 24-word
  KAT vector is added using a standard-style test mnemonic, never a realistic one.
  > ⚠️ **AMENDED 2026-08-18 during implementation (1.10.4), founder-approved.** This ADR names
  > *"the 3-word quiz"* as the mitigation for the human cost of 24 words. Holding that number fixed
  > while the phrase doubled would have quietly halved the check: 3-of-12 samples a quarter of the
  > phrase, 3-of-24 samples an eighth — and this quiz is the one gate standing between a user and an
  > unbacked-up wallet. **`QUIZ_WORDS` is 6**, restoring the original proportion. Nothing else in
  > the decision changes; `pickQuizPositions` already scaled to any phrase length.
  > 🔒 Also settled here, having been left open by this ADR: **creating** a 12-word wallet is not
  > offered — no toggle, no advanced option. Import still accepts 12 and 24. An irreversible
  > entropy downgrade behind a friendly label is a trap rather than a choice, and it would have
  > required a new `GENERATE` protocol field that nothing else needs.
