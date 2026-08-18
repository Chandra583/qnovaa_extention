---
title: PRD
type: product
status: living
phase: "1.5"
updated: 2026-07-14
tags: [qnovaa, prd, requirements]
---

# QNovaa — Product Requirements Document (PRD)

**Version:** 1.0 · **Date:** July 2026 · **Owner:** Founder (Jarvis) · **Status:** Approved for build
**Companion docs:** `phases.md` (build order), `rules.md` / `CLAUDE.md` (AI coding guardrails), `SECURITY.md` (threat model, created in task 1.7.4)

> Precedence: where documents disagree, `rules.md` 🔒 rules > `phases.md` order > this PRD's detail.
> This PRD says WHAT and WHY. `phases.md` says WHEN and in what order. `rules.md` says NEVER/ALWAYS.

---

## 1. Product overview

### 1.1 One-liner
QNovaa is a self-custody, multi-chain crypto wallet engineered from day one to survive the
transition to post-quantum cryptography — passkey-first security today, NIST-standardized
PQ signatures tomorrow, with no rewrite and no user migration pain in between.

### 1.2 The product in three sentences
Today's wallets sign with ECDSA, which a sufficiently capable quantum computer breaks — and
"harvest now, decrypt later" means exposed public keys are already being collected. NIST
finalized replacement algorithms (FIPS 203/204/205) in August 2024, but no mainstream
consumer wallet has shipped them. QNovaa ships a best-in-class classical wallet now, built
on a crypto-agile architecture where post-quantum signing is a configuration change, not a
rebuild — and proves it with a working hybrid-signing demo on testnet.

### 1.3 What QNovaa is NOT (scope fences)
- Not an exchange, not custody, not a fiat on/off-ramp (MVP has zero KYC surface)
- Not a memecoin project — a security company; tone is precise, technical, trustworthy
- Not a quantum-hype wallet: no PQ signing on real funds until third-party audit passes
- Not a dApp browser in MVP (EIP-1193 provider injection deferred to v1.1)

### 1.4 Positioning & differentiation
| Axis | Incumbents (MetaMask/Trust) | PQ-native chains (QRL/QAN) | QNovaa |
|---|---|---|---|
| PQ readiness | none / roadmap talk | yes, but own isolated chain | PQ-ready on chains people actually use (EVM) |
| Signing scheme risk | ECDSA only | XMSS (stateful — footgun) | stateless-only policy; hybrid ECDSA+ML-DSA path |
| Auth | password + extension | varies | WebAuthn passkeys day one |
| Key isolation | mixed | varies | Web Worker vault; keys never on main thread |
| Target user | global generic | crypto-natives | India/UAE/South Asia retail + remittance corridor |

Closest direct competitor: QSafe by Quranium (Dubai, launched June 2025, overlapping
algorithms and geography). Monitor; differentiate on EVM-native focus, passkey UX,
stateless-signing rigor, and honest standards posture (FIPS 206 is draft — say so).

---

## 2. Goals, non-goals, success metrics

### 2.1 Goals (Phase 1 / MVP)
1. Ship a Chrome extension wallet to a 100–500 user closed beta (the TGE gate)
2. Prove the crypto-agile architecture with a working ECDSA+ML-DSA hybrid demo on BSC testnet
3. Zero key-compromise incidents attributable to wallet architecture during beta
4. Establish the security-first brand with verifiable engineering choices (open threat model)

### 2.2 Non-goals (MVP)
- Revenue, token utility activation, staking, governance
- iOS/Android (Phase 3), web app (Phase 2)
- PQ signing on mainnet/real funds (audit-gated, crypto Phase 1)
- Multi-seed / multi-wallet profiles, hardware-wallet pairing, address book sync

### 2.3 Success metrics
| Metric | Target | Measured via |
|---|---|---|
| Beta activations (wallet created + backup verified) | ≥100 (gate), 500 (stretch) | local analytics-free counter via opt-in beta telemetry ping |
| Backup verification completion rate | ≥95% of creates | funnel event (no PII) |
| Successful testnet sends | ≥80% of active users complete ≥1 | tx counter |
| Crash-free sessions | ≥99.5% | Sentry |
| Simulation catch rate | 100% of deliberately-reverting test txs blocked in QA | e2e suite |
| Secret-leak incidents (storage/logs/telemetry) | 0, verified by automated audit test | task 1.7.2.2 |
| Investor demo | 1 recorded end-to-end hybrid testnet tx | task 1.9.4 |

---

## 3. Users & personas

### 3.1 Primary — "Rohan", retail crypto holder (India, 24–38)
Holds $500–$15K across BSC/ETH, burned by or afraid of seed-phrase loss (the #1 fear —
69% of H1-2025 losses were key/seed compromise; 58% of users believe seeds are recoverable).
Uses phone + laptop Chrome. Wants: not to get drained, not to lose his seed, gas that makes
sense. Does not care about quantum until it's explained in one sentence — then it's a
tie-breaker versus MetaMask.
**Design consequences:** mandatory backup verification; plain-language tx previews;
approval warnings; passkey unlock (no password to forget).

### 3.2 Secondary — "Ayesha", remittance-adjacent user (India↔UAE corridor)
Moves value between Dubai and home. Stablecoin-heavy (USDT on BSC). Values: low fees,
recipient address certainty, history she can show. **Design consequences:** BEP-20
first-class, QR receive, checksummed-address enforcement, activity export (post-MVP).

### 3.3 Tertiary — "the diligence engineer" (investor/institutional evaluator)
Reads the repo before the deck. Checks: is the signer really abstracted, is the descriptor
real, do they overclaim FIPS status. **Design consequences:** honest standards labeling
everywhere; [[SECURITY]] public; the testnet hybrid demo runnable from a build flag.

### 3.4 Explicit non-user (MVP)
DeFi power-users needing dApp connections (no provider injection yet) and users on
Firefox/Safari (Chrome-only MVP).

---

## 4. Product requirements — Phase 1 (Chrome extension MVP)

Requirement IDs map to [[phases]] steps. Priority: P0 = MVP-blocking, P1 = should-ship, P2 = nice.

### FR-1 Onboarding & wallet lifecycle (phases 1.3–1.4) — P0
- FR-1.1 Create wallet: passkey registration → mnemonic generated in worker → shown once
- FR-1.2 Mandatory backup verification: 3 random word positions re-entered; **receive
  functionality hard-locked until passed**; no skip path (deliberate; see [[rules]])
- FR-1.3 Import wallet: 12/24 words, per-word BIP-39 validation, checksum verified in worker
- FR-1.4 Unlock: passkey tap per popup open (PRF passwordless where supported; passphrase
  fallback always configured as recovery)
- FR-1.5 Wipe wallet: double-confirm + type-to-confirm; erases envelope + credential metadata
- Acceptance: e2e — create→quiz→receive unlocks; quiz refusal keeps receive locked across
  popup restarts; import of reference mnemonic yields reference address.

### FR-2 Send / receive on BSC (phase 1.5) — P0
- FR-2.1 Receive: address + QR, scheme badge from descriptor, gated on backup verification
- FR-2.2 Send native BNB: EIP-55 validation, gas estimate, max-minus-fee helper, nonce ledger
- FR-2.3 Send BEP-20: curated registry (QNC/USDT/USDC on BSC; USDT/USDC on Ethereum and Polygon)
  + custom token by address; bigint-only amount math.
  ⚠️ BUSD was dropped from the defaults in 1.11.1 (sunset). 🔒 Every curated address is read back
  from its own chain by `pnpm tokens:verify`; decimals are per-entry and never defaulted, because
  USDT is 18 decimals on BSC and 6 on Ethereum and Polygon
- FR-2.4 Transaction preview (every signing flow, no exceptions): plain-language decoded
  action, recipient, amount, max fee, chain badge, simulation verdict
- FR-2.5 Simulation Level 1: eth_call revert + reason; calldata decode
  (transfer/approve/transferFrom); **unlimited-approval red warning with extra confirm +
  exact-amount alternative**
- FR-2.6 Activity: local history, status (pending/confirmed/failed), BscScan links
- Acceptance: testnet e2e sends (native + token) succeed; reverting tx blocked with
  readable reason; unlimited approve triggers warning path; rapid double-send does not
  collide nonces.

### FR-3 Multi-chain read-only (phase 1.6) — P0
- FR-3.1 Balances on BSC + Ethereum + Polygon (native + major tokens, multicall where available)
- FR-3.2 ETH/Polygon signing refused at worker level (defense in depth, tested)
- FR-3.3 Fiat display OFF by default (privacy); single aggregate endpoint if enabled — P2
- Acceptance: funded test address shows correct balances on all 3; forged ETH sign
  request rejected with typed error.

### FR-4 Security architecture (phases 1.1–1.2, 1.7) — P0 (the product IS this)
- FR-4.1 All key material lifecycle inside a popup-spawned Web Worker; dies with popup
- FR-4.2 AES-256-GCM VaultEnvelope v1 (versioned; AAD binds version+descriptor); Argon2id
  (hash-wasm) + HKDF domain-separated derivation
- FR-4.3 4-byte crypto-agile descriptor `[version|scheme|params|flags]`; ECDSA=0x00;
  flags bit0 reserved for entitlement tiers
- FR-4.4 Signer interface returns SignatureBundle (array) — hybrid seam live from day one
- FR-4.5 Typed, runtime-validated worker protocol; responses structurally cannot carry secrets
- FR-4.6 Idle auto-lock (default 5 min) + lock on popup close
- FR-4.7 CSP `script-src 'self' 'wasm-unsafe-eval'`; permissions = `storage` only
- FR-4.8 Automated secret-leak audit in CI (storage snapshot grep post-e2e)
- Acceptance: 1.7 security suite green; manual red-team hour finds no secret egress.

### FR-5 Beta distribution (phase 1.8) — P0
- FR-5.1 Chrome Web Store unlisted; privacy policy on qnovaa.com
- FR-5.2 Sentry errors-only, address/0x-string scrubbing, no session replay
- FR-5.3 Testnet default; mainnet explicit opt-in; staged rollout 20→100→500
- Acceptance: invited tester installs from listing; test error arrives in Sentry PII-clean.

### FR-6 Investor hybrid demo (phase 1.9, parallel; demo builds only) — P1
- FR-6.1 MlDsaSigner (@noble/post-quantum) as scheme 0x01 behind the same Signer interface
- FR-6.2 ERC-4337 testnet path (Dilithium verifier + simple account + public bundler)
- FR-6.3 Demo flag build shows dual signatures (64 B ECDSA vs 2,420 B ML-DSA) on a real testnet tx
- FR-6.4 Hard guardrails: mainnet chainIds refused in core; flag excluded from store builds;
  claim language = "working hybrid PQ signing on testnet" (never "production PQ")
- Acceptance: recorded flow with testnet explorer link.

---

## 5. Phase 2 requirements summary (web app) — detail lives in [[phases]] §2
- Same core, zero chrome.* leakage (portability audit gate)
- WebAuthn on app.qnovaa.com RP; IndexedDB envelope storage; same envelope format
  (cross-product compatibility contract — versioned, never forked)
- Feature parity port (UI-only; core changes = broken abstraction = stop and fix)
- WalletConnect v2 wallet-side (the web dApp story) — all WC requests route through the
  same preview/simulation path; origin displayed; sessions revocable
- Strict headers: CSP, COOP/COEP, HSTS; no third-party scripts on vault routes

## 6. Phase 3 requirements summary (mobile) — detail lives in [[phases]] §3
- React Native (Expo dev-client), same TS core
- Vault key wrapped by Secure Enclave / Android Keystore (StrongBox where present),
  biometric-gated, invalidate-on-biometric-change
- Same VaultEnvelope: a backup restores across extension/web/mobile (CI-tested)
- FLAG_SECURE / screenshot obscuring on mnemonic screens; QR scanning (strict payload
  validation: address or EIP-681 only); local-only notifications
- TestFlight / Play Internal tracks; self-custody store-policy wording

---

## 7. Cryptographic roadmap (product view — orthogonal to phases)

| Crypto phase | What users get | Gate to enter |
|---|---|---|
| 0 (ships with MVP) | ECDSA signing; PQ-ready architecture; passkeys; simulation | — |
| 1 Hybrid | ECDSA+ML-DSA-44 dual signatures on EVM (ERC-4337); SLH-DSA-128s backup auth | **Third-party audit complete ($150K–400K)**; liboqs-wasm replaces @noble |
| 2 PQ-preferred | PQ default, classical for compatibility | Phase 1 stable; gas economics viable (watch EIP-8051 precompile) |
| 3 PQ-only | Classical retired | Q-Day pressure / regulatory mandate |

Standards posture (must stay accurate in ALL materials): FIPS 203/204/205 final (Aug 2024);
**FIPS 206 (FALCON) still draft**; liboqs carries a production-use disclaimer and is not
FIPS-validated. XMSS/LMS permanently banned (stateful). **FALCON-512 is descheduled** — the
native L1 that was its only home is dropped (ADR-023), so FALCON is out of scope rather than
pending. Its FIPS 206 draft status stays quotable as a fact about the standard; it is no longer
a QNovaa roadmap item.

---

## 8. Technical constraints & stack (locked)

- pnpm monorepo: `packages/core` (UI-free, platform-free) + `apps/extension` (+ web, mobile later)
- React + TypeScript strict + Vite + CRXJS; Manifest V3; ethers v6 (incl. BIP-39/32/44 —
  no extra mnemonic libs); hash-wasm (Argon2id); WebCrypto (AES-GCM, HKDF); zustand
  (public state only); Tailwind; Vitest + Playwright; zod protocol validation
- Chains: BSC 56/97 transact; ETH 1 + Polygon 137 read-only; public RPC behind RpcProvider failover
- Existing on-chain assets (context, do not rebuild): QNC token
  `0xaB971AF77039e52F69961F60c2F1038cab139d25`, vesting
  `0x3Db2FCdF2480EBEADD48B018d361017D6622603f` (BSC mainnet, verified)

## 9. Compliance, privacy, regulatory context
- Self-custody, no KYC surface in MVP; no server-side account system
- Privacy defaults: no analytics on vault surfaces; fiat pricing off by default; Sentry scrubbed
- Regulatory tailwinds informing the PQ roadmap (not MVP obligations): ANSSI 2027 guidance,
  DORA, CNSA 2.0 timelines; markets: India (MeitY awareness), UAE (VARA)
- Store policies: Chrome Web Store crypto-wallet rules (MVP), Apple/Google wallet policies (Phase 3)

## 10. Risks & mitigations (top 6)
| Risk | Impact | Mitigation |
|---|---|---|
| MV3 service-worker lifecycle breaks session/pending-tx UX | Medium | Popup-owned worker design (accepted); pending ledger in background SW + alarms |
| WebAuthn PRF not supported on user's authenticator | Medium | Hybrid fallback path is a P0 requirement, not an edge case |
| Public RPC rate-limits during beta | Low | Failover list + config-swappable paid key (decision D) |
| Solo-founder bus factor / burnout | High | Ruthless MVP scope; [[phases]] prevents scope creep; demo track time-boxed |
| Overclaiming PQ status damages credibility | High | [[rules]] forbids it; FIPS-206-draft labeling enforced in all docs |
| Audit cost delays crypto Phase 1 | Medium | Beta/TGE do not depend on it; hybrid demo satisfies investor proof on testnet |

## 11. Open questions (tracked, non-blocking)
1. Beta cohort sourcing & incentive (waitlist from qnovaa.com? QNC-based reward post-TGE?)
2. Argon2id final parameters after device benchmarking (1.2.1.1 calibration)
3. Custom-token spam/scam list source for the token registry (P1)
4. Fiat price provider IF enabled later (privacy-preserving aggregate) (P2)
5. Audit firm shortlist timing (Trail of Bits / NCC / Kudelski) — needed before crypto Phase 1, not before beta

## 12. Glossary (for any reader/AI touching this repo)
**VaultEnvelope** — versioned ciphertext container (AES-256-GCM + KDF params + IV + AAD).
**Descriptor** — 4-byte per-account tag `[version|scheme|params|flags]`; scheme 0x00=ECDSA, 0x01=ML-DSA (demo).
**SignatureBundle** — array of `{scheme, bytes}` returned by every Signer; length 1 in crypto Phase 0.
**PRF path** — WebAuthn prf extension output → HKDF → KEK that wraps the vault key (passwordless unlock).
**Crypto Phase vs Product Phase** — orthogonal tracks; see §7 vs §4–6. Never conflate.
**HNDL** — harvest-now-decrypt-later; why PQ migration is urgent before quantum computers arrive.
