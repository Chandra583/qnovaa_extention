---
title: Product Context
type: product
status: canonical
phase: "1.5"
updated: 2026-07-14
tags: [qnovaa, product, strategy, market]
---

# QNovaa — Complete Product Context (product.md)

**Version:** 1.0 · **Date:** July 2026 · **Status:** Canonical product knowledge base
**Audience:** any AI session or human contributor who needs to understand WHAT QNovaa is,
WHO it serves, WHY it exists, and WHERE it is going — before touching code.
**Companions:** `prd.md` (MVP requirements) · `phases.md` (build order) · `rules.md` (guardrails)
· `architecture.md` (technical how) · `memory.md` (current state)

> Read this file when you need product context, user context, or future-feature context.
> Build order still comes ONLY from [[phases]]. Nothing in this file authorizes building
> a future feature early. Where this file and [[rules]] conflict, [[rules]] wins.

---

## 1. What QNovaa is — the complete picture

**One line:** QNovaa is a self-custody, multi-chain crypto wallet engineered from day one
to survive the transition to post-quantum cryptography — the wallet you won't have to
abandon when quantum computers arrive.

**The full picture:** QNovaa is a security company shipping a consumer product. The product
starts as a Chrome extension wallet (ECDSA signing on BSC, read-only ETH/Polygon), grows
into a web app and mobile app on one shared core, progressively activates post-quantum
signing (ML-DSA via ERC-4337, SLH-DSA backup auth, ML-KEM encrypted messaging). Every stage runs on the
same crypto-agile foundation: one master seed, a 4-byte account descriptor, a Signer
interface that returns signature arrays, and domain-separated key derivation — so each new
cryptographic era is a configuration change, not a migration.

**Brand identity:** QNovaa (product) · QNC (token) · qnovaa.com (live site).
Tone: precise, technical, trustworthy. A security company, never a meme project.
Earlier names (QWallet, NovaWallet) are dead — never use them.

---

## 2. The problem we are solving (three stacked problems)

### 2.1 The quantum problem (the strategic one)
- Every mainstream chain (BTC, ETH, BSC, Polygon, SOL) secures funds with elliptic-curve
  signatures (ECDSA/EdDSA). Shor's algorithm on a cryptographically relevant quantum
  computer (CRQC) breaks them — not "weakens," breaks.
- **Harvest-Now-Decrypt-Later (HNDL):** adversaries record protected data today to crack
  when hardware matures. On-chain, the REAL exposure is any address whose public key is
  already visible: reused addresses, old pay-to-pubkey outputs, and every account that has
  ever sent a transaction. (Important correction we enforce: the "mempool archive" framing
  is mostly wrong — exposed public keys in old UTXOs/accounts are the actual vector.)
- Scale of exposure (state clearly, with assumptions): ~$402B of Bitcoin sits in
  quantum-vulnerable address patterns at ~$58.3K/BTC (≈6.9M BTC); at higher BTC prices the
  same coins are ~$745B. With ETH/SOL added, total exposed value ≈ $600B+ at the lower
  price point. Always cite the BTC price assumption when using these figures.
- Timeline (honest version): expert base case for a CRQC is the early-to-mid 2030s, with
  serious minority estimates earlier. Mosca's inequality is the decision rule: if
  (data shelf-life + migration time) > time-to-CRQC, you are already late. Crypto assets
  have indefinite shelf-life → migration should have started already.
- NIST finalized the replacements in August 2024: FIPS 203 (ML-KEM/Kyber), FIPS 204
  (ML-DSA/Dilithium), FIPS 205 (SLH-DSA/SPHINCS+). FIPS 206 (FALCON/FN-DSA) is still a
  DRAFT — we never claim otherwise.

### 2.2 The key-management problem (the one users actually feel)
- Users fear losing their own keys far more than they fear quantum computers:
  ~69% of H1-2025 crypto losses trace to key/seed compromise, and ~58% of users believe a
  seed phrase is resettable (it is not).
- Consequence for product: mandatory verified backup before first receive, passkey-first
  auth (nothing to forget), plain-language transaction previews, drain-attempt warnings.
  Quantum readiness is the moat; day-one key safety is the purchase reason.

### 2.3 The trust problem (the market one)
- Wallet users in our target markets have been burned by rug pulls, drainer dApps,
  unlimited-approval scams, and opaque wallets. Trust is won with verifiable engineering:
  open threat model, worker-isolated keys, simulation before signature, honest standards
  labeling. "A security company, not a wallet with security features."

---

## 3. Why now (the four converging clocks)
1. **Standards clock:** FIPS 203/204/205 final since Aug 2024 → building on final standards
   is now possible; the excuse for waiting is gone.
2. **Regulatory clock:** ANSSI (France) wants hybrid PQ transition phased by ~2027;
   CNSA 2.0 sets US national-security migration milestones (2025–2033); DORA raises the
   bar for financial-sector operational resilience in the EU. Regulated custodians and
   fintechs will need PQ answers before retail feels the urgency.
3. **Hardware clock:** error-corrected qubit progress (logical-qubit demos accelerating)
   keeps compressing CRQC timelines; every hardware milestone is free marketing for us.
4. **Competition clock:** the consumer PQ-wallet lane is essentially EMPTY. Incumbents
   (MetaMask, Trust, Phantom) have roadmap talk at best. PQ-native chains (QRL, QAN) are
   isolated ecosystems. The closest mover (QSafe by Quranium, Dubai, June 2025) validates
   the market and shares our geography — we out-execute on EVM-native focus, passkey UX,
   stateless-signing rigor, and honesty about draft standards.

---

## 4. Target market & users (who we serve, in priority order)

### 4.1 Geography
- **India (primary):** huge retail crypto base, mobile-first, high scam exposure, strong
  developer mindshare. MeitY quantum-awareness programs create a policy tailwind.
- **UAE / Dubai (secondary):** capital hub, VARA licensing regime, custody/institutional
  density, crypto-friendly regulation. The institutional wedge.
- **India ↔ UAE remittance corridor (~$80B/yr):** the strongest near-term commercial hook —
  stablecoin transfers with fee and speed advantages, secured by a wallet users trust.
- **South Asia + Singapore (growth):** Pakistan/Bangladesh/Sri Lanka retail + Singapore as
  the institutional/regulatory anchor for APAC expansion.

### 4.2 Retail personas (product-shaping)
- **"Rohan" — retail holder, India, 24–38.** $500–$15K across BSC/ETH. Terrified of seed
  loss (rightly). Chrome + Android. Buys because: passkey unlock, forced verified backup,
  anti-drain warnings. Quantum story is the tie-breaker, not the hook.
  → Shapes: onboarding, backup quiz, plain-language previews, approval warnings.
- **"Ayesha" — corridor user, Dubai↔India.** Stablecoin-heavy (USDT on BSC). Needs cheap,
  certain transfers and clean history. → Shapes: BEP-20 first-class, QR receive,
  checksummed addresses, (later) history export & INR/AED display.
- **"The diligence engineer" — evaluator at a fund/custodian.** Reads the repo before the
  deck. → Shapes: public [[SECURITY]], honest FIPS labeling, runnable testnet PQ demo,
  ADR discipline.

### 4.3 Institutional adoption ladder (Week-4 research ordering)
Sovereign/strategic holders → Whales/family offices → Allocators (funds) → Custodians.
Custodian interest (e.g., Copper for the UAE/VARA angle) is the single most valuable
demand evidence for fundraising and B2B. Product consequence: audit-gated PQ,
compliance-friendly documentation, and (future) policy controls/multi-approval workflows.

### 4.4 Explicit non-users (MVP)
DeFi power-users needing dApp injection (v1.1), Firefox/Safari users (Chrome first),
users wanting custodial recovery (we are self-custody; social recovery comes later as
guardian network, not as custody).

---

## 5. The full product vision — every layer, current to future

> Build order authority remains [[phases]]. This section is the COMPLETE map so any session
> understands where each piece belongs. Tags: [MVP] shipping now · [v1.1] fast-follow ·
> [v2] post-audit crypto era · [LT] long-term.

### 5.1 Wallet core (the foundation)
- [MVP] Self-custody HD wallet: BIP-39/32/44, one master seed, ECDSA secp256k1 (scheme 0x00)
- [MVP] Crypto-agile account descriptor [version|scheme|params|flags] on every account
- [MVP] Signer interface returning SignatureBundle (array) — the hybrid seam
- [MVP] 24-word / 256-bit recovery phrases by default (ADR-029); import accepts 12 and 24. 🔒 The
  seed is the entropy ceiling for every key derived from it and is fixed at creation
- [MVP] Curated token list per chain with import-by-address, address-keyed artwork, and a
  duplicate-symbol warning. 🔒 No remote images and no token-detection API: a per-token logo or
  balance lookup would disclose which tokens a wallet holds
- [MVP] Web Worker vault: keys exist only in an isolated worker; die on popup close
- [MVP] AES-256-GCM VaultEnvelope at rest; Argon2id + HKDF (SHAKE256-ready labels)
- [MVP] WebAuthn passkeys day one: PRF passwordless unlock where supported, passphrase
  recovery always configured
- [MVP] Mandatory 3-word backup verification before receive unlocks
- [v2] SLH-DSA-128s (SPHINCS+) backup authentication — hash-based, offline, defense-in-depth
- [v2] Encrypted cross-device vault sync (envelope-level, E2E; no plaintext ever server-side)
- [LT] MPC/threshold signing option for institutional accounts (key ops already structured
  to allow splitting)

### 5.2 Transactions & safety
- [MVP] Send/receive BNB + BEP-20 on BSC; read-only balances on ETH + Polygon
- [MVP] Simulation Level 1: revert dry-run + calldata decode + unlimited-approval red
  warnings; plain-language preview; EIP-712 typed-data display
- [MVP] Nonce ledger (rapid-send safe), activity history, BscScan links
- [v1.1] dApp connectivity: EIP-1193 provider injection (extension) with per-origin
  permissions; every dApp request forced through the same preview/simulation pipeline
- [v1.1] Simulation Level 2: balance-diff via trace-capable RPC; Level 3 external
  intel (Blockaid-class) as pluggable SimulationProvider
- [v2] ERC-4337 account abstraction: smart accounts whose validateUserOp verifies ML-DSA —
  the EVM vehicle for PQ signing (gas today ~4.9–8.1M per verification; EIP-8051-style
  precompiles watched as the cost-collapse trigger)
- [v2] Sign-capable ETH/Polygon once the 4337 PQ path is live (chain allowlist expands)
- ~~[LT] Cross-chain PQ transfers on the native L1 + bridges~~ — **dropped with the L1, 2026-07-31**

### 5.3 Recovery & guardians (the QNC-utility flagship)
- [v2] Guardian network social recovery: Shamir Secret Sharing of a recovery secret across
  user-chosen guardians; threshold reconstruction; time-locked, on-chain-verifiable
  recovery ceremonies. Guardians stake QNC; misbehavior slashed (50% of slash burned).
- [v2] Guardian dashboard, health checks, share-rotation on guardian change
- 🔒 Design constraint inherited forever: recovery must never require a stateful signature
  scheme and must never move the seed itself — shares reconstruct a recovery KEY, not the seed.

### 5.4 Messaging (Pro-tier flagship)
- [v2] Wallet-to-wallet encrypted messaging: ML-KEM-768 (Kyber) + X25519 hybrid KEM,
  descriptor scheme byte 0x03 reserved; payment requests + tx-attached notes first,
  free-form chat later. Privacy stance: metadata-minimal, no server-side plaintext.

### 5.5 Premium & entitlements
- [MVP groundwork] Entitlement bit (descriptor flags bit0) exists from day one so tiers
  are a flag, not a migration.
- [v2] Tiers (indicative — pricing NOT final; two candidate schemes exist in research
  ($4.99/$12.99 vs $5.99/$2.99) and MUST be reconciled before any public/investor use):
  - **Free:** full self-custody wallet, classical signing, simulation
    <!-- "(LT) FALCON L1 signing" removed 2026-08 — the L1 is dropped and FALCON with it (ADR-023). -->

  - **Plus (~$4.99/mo candidate):** ML-DSA EVM PQ signing (4337), advanced simulation,
    priority RPC
  - **Pro (~$12.99/mo candidate):** Kyber encrypted messaging, guardian network premium
    features, multi-device sync
- [v2] 20% of premium revenue burned in QNC on-chain (deflationary loop)

### 5.6 Platforms
- [MVP] Chrome extension (MV3) → closed beta 100–500 users = TGE gate
- [Phase 2] Web app (app.qnovaa.com), same core, WalletConnect v2 wallet-side
- [Phase 3] Mobile (React Native): Secure Enclave/Keystore-wrapped vault key, biometrics,
  QR scanning, FLAG_SECURE screens — same envelope, cross-device restore
- ~~[LT] Native post-quantum L1~~ — **DROPPED 2026-07-31 (FOUNDER DECISION).** QNovaa is a
  wallet, not a chain. Recorded rather than deleted, because it was public: the marketing site and
  the whitepaper both advertised it, and both have been corrected. Rationale: the L1 was always
  described here as "the furthest-out bet; everything before it must stand alone commercially" —
  and the wallet does stand alone. Building a chain would have split a solo-founder team across two
  products with no shared users. **Consequence:** FALCON-512 loses its only planned home
  ([[phases]] crypto track) and QNC's gas/staking-asset story narrows to the guardian network
  ([[phases]] token track). Reversing this needs a new decision, not a quiet reinstatement.

### 5.7 Token utility (context — wallet MVP builds NONE of this)
QNC (BEP-20, live): stake → guardian node eligibility (Shamir shares custody role);
stake → premium feature access; stake → governance weight; 20% premium-revenue burn;
50% guardian-slashing burn. Supply 500M fixed, 18 decimals, no tax/blacklist/pause/mint.
Contracts (BSC mainnet, verified — context only, never rebuild):
QNCToken 0xaB971AF77039e52F69961F60c2F1038cab139d25 ·
QNCVesting 0x3Db2FCdF2480EBEADD48B018d361017D6622603f (330M across 6 buckets).

---

## 6. Cryptographic roadmap (the four phases — product framing)

| Phase | User-visible promise | Entry gate |
|---|---|---|
| 0 (now) | "Best classical wallet, engineered PQ-ready; your backup already covers future PQ accounts" — **plus PQ Lab**: a real ML-DSA-44 signature you can produce and verify in-wallet on testnet (ADR-022). Funds are ECDSA-secured; PQ Lab holds nothing | ships with MVP |
| 1 Hybrid | "Your transactions carry BOTH classical and post-quantum signatures" (ECDSA+ML-DSA via 4337; SLH-DSA backup auth) | third-party audit complete ($150K–400K); liboqs-wasm replaces demo lib |
| 2 PQ-preferred | "Post-quantum by default" (classical kept for compatibility per chain) | Phase 1 stable + gas viable (precompile watch) |
| 3 PQ-only | "Classical retired" | Q-Day pressure / regulatory mandate |

Algorithm-to-job map (one algorithm per job, never improvised):
ECDSA secp256k1 = today's EVM signing (0x00) · ML-DSA-44 = EVM PQ signing via 4337 (0x01)
· SLH-DSA-128s = backup authentication (0x02) · ML-KEM-768 = messaging KEM (0x03).
~~FALCON-512 = native L1 signing~~ — **descheduled 2026-07-31 with the L1 (ADR-023).** It had
exactly one job on this map; the L1 was it. The `0x1x` reservation is released. Re-entry needs a
new justification AND FIPS 206 final — a finalized standard alone is not a reason to build.
Permanent ban: XMSS/LMS or ANY stateful scheme, in any component, forever.
Investor demo track: hybrid signing on BSC TESTNET (@noble/post-quantum, **in every build — there
is no demo flag, ADR-022**) — claim language is exactly "working hybrid PQ signing on testnet."

---

## 7. Competitive landscape (know the field)

| Player | What they are | Their weakness vs us |
|---|---|---|
| MetaMask / Trust / Phantom | incumbent EVM/SOL wallets, huge distribution | zero shipped PQ; password-era auth; our entire moat is their roadmap gap |
| QRL | PQ-native L1 (XMSS) | stateful signing (backup-restore forgery footgun we ban); isolated ecosystem |
| QANplatform | PQ-hybrid L1 | own-chain gravity; not where users' assets live |
| Algorand | shipped Falcon-1024 state proofs | chain-level, not a consumer wallet story |
| Quranium / QSafe | Dubai PQ wallet+chain (June 2025) | closest competitor: overlapping algos + geography; we differentiate on EVM-native assets, passkey UX, stateless rigor, honest FIPS labeling — monitor every release |
| Ethereum core roadmap | PQ research (Glamsterdam → Hegotá sequence; EIP-8051-class precompiles) | multi-year horizon; we ride it (cheaper ML-DSA verify) rather than compete |

Our three white spaces: (1) PQ on chains where assets already live (EVM), (2) consumer-grade
UX for PQ (passkeys, previews), (3) the India/UAE corridor wedge nobody security-first owns.

---

## 8. Business & go-to-market context (so code decisions align)
- Beta (100–500 users) is the TGE gate — the wallet earns the token event, not vice versa.
- Revenue: premium tiers (§5.5). MVP monetizes nothing; it builds trust.
  <!-- "(LT) L1 economics" removed 2026-08 — the L1 is dropped (ADR-023, §5.6). QNC's
       gas/staking-asset story narrows to the guardian network. -->

- Fundraising posture: pre-seed/seed conversations run on the testnet hybrid demo +
  architecture honesty; the $150K–400K audit is the headline use-of-funds for crypto Phase 1.
- Custodian conversations (Copper et al. for UAE/VARA) are demand-evidence priority #1.
- Every public claim must survive the diligence engineer: named sources, dated standards,
  draft-vs-final honesty. Overclaiming is a fireable offense for the brand.

---

## 9. Honest caveats — never contradict these anywhere
1. FIPS 206 (FALCON) is a DRAFT. Never "finalized."
2. liboqs is NOT FIPS-validated and carries a production-use disclaimer. Never "audited."
3. The PQ demo is TESTNET. Production PQ waits for the third-party audit.
4. EIP-7702 does NOT replace ECDSA — never claim account abstraction alone solves quantum.
5. HNDL on-chain vector = exposed public keys (reused addresses, old outputs), not
   "mempool archives."
6. BTC-at-risk figures require their price assumption stated ($402B @ ~$58.3K vs
   ~$745B @ higher prices).
7. Pricing tiers are UNRECONCILED between research docs — flag as indicative until the
   canonical numbers sheet lands.
8. JS memory zeroization is best-effort; the worker boundary reduces, not erases, risk.
9. A compromised UI can still ASK the user to approve bad things — simulation + plain
   language is mitigation, not immunity.
10. We are self-custody: lose the seed AND all recovery paths → funds are gone. The product
    reduces that risk (backup quiz, guardians later); it cannot eliminate it.
11. On-chain PQ verification in the demo is **SLH-DSA**, not ML-DSA. ML-DSA is signed and verified
    **locally only**. Never claim "ML-DSA verified on-chain." (ADR-021)
12. **PQ Lab ships in the public build, but it is a demonstration, not protection.** It signs a
    message on testnet; it holds no funds, has no address, and moves nothing. Every real coin in the
    wallet is secured by ECDSA. "Quantum-ready", never "quantum-proof". (ADR-022)

---

## 10. North-star product principles (tie-breakers for any decision)
1. **Security is the product.** When UX and key safety conflict, key safety wins; then we
   engineer the UX until it doesn't feel like a tax (passkeys are the proof).
2. **Crypto-agility over crypto-heroics.** We integrate standardized algorithms behind
   seams; we never invent cryptography.
3. **Honesty compounds.** Draft means draft; testnet means testnet. The diligence engineer
   is always in the room.
4. **One core, many shells.** Features land in packages/core once and reach every platform.
5. **The user's fear is seed loss.** Every release must make self-custody feel safer than
   the alternative, or the quantum story never gets heard.
6. **Stateless forever.** No signature counters, no OTS indexes, no exceptions.
7. **[[phases]] is the only build order.** Vision here, sequence there, guardrails in [[rules]].
