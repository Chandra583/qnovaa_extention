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
> written justification block in `SECURITY.md`"* — and [[qnovaa/CLAUDE|CLAUDE]]'s doc table points here. The file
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

**Every transaction is signed with ECDSA secp256k1.** Funds are ECDSA-secured, full stop —
`tx/sign.ts:34` collapses the bundle into an `ethers.Signature` (65 B, secp256k1), which is what an
EOA transaction structurally is (ADR-024).

⚠️ **Corrected 2026-08-04.** This paragraph previously read *"There is **zero** post-quantum signing
in this build."* That was written before ADR-022 and is **false**: `MlDsaSigner` (0x01) compiles
into the shipped crypto worker and **PQ Lab performs real ML-DSA-44 signing in every build**,
including the store build. What is true is narrower and must be stated precisely:

- ✅ **Real PQ signing ships** — ML-DSA-44 (FIPS 204 final), key derived from the BIP-39 master seed,
  signed and verified in-wallet. Not a mock, not a stub.
- 🔒 **It signs MESSAGES, never transactions** — EIP-191 personal-sign, so the digest is
  structurally incapable of being a transaction hash. No account, no address, nothing persisted.
- 🔒 **Testnet only** — `mldsa.ts:52` refuses every chainId but 97, at the core level.
- 🔒 **Nothing PQ is verified on-chain** (ADR-025), and no PQ path touches mainnet funds before the
  third-party audit ([[product]] §6).

The architecture is PQ-*ready* (one seed, a scheme byte, a signer registry — [[architecture]] §4).
🔒 The distinction that keeps every claim honest: **PQ signing exists and works; PQ does not yet
secure funds.** Understating the first is as much an integrity error as overstating the second.

---

## 2. Threat model — what each compromise actually buys an attacker

| Attacker gets… | They CAN | They CANNOT |
|---|---|---|
| **chrome.storage dump** (stolen laptop, exfiltrated profile) | read the `VaultEnvelope` ciphertext, the passkey `credentialId`, the public `prfSalt`, and Argon2 params | decrypt anything — they need the passphrase (Argon2id) **or** the authenticator (WebAuthn PRF) |
| **The popup / a page-level XSS** | ask the user to approve things; read public state (addresses, balances); *and* — honestly — derive the KEK from a PRF handle the user has just unlocked with, then open the envelope | do this **without** the user completing an unlock |
| **The background service worker** | see pending-tx metadata and network prefs | touch key material — it never receives any ([[architecture]] §2) |
| **The crypto worker** | everything — game over | — this is why nothing else may cross into it, and why it has **no network client at all** (ADR-014: a compromised vault has nowhere to send the keys) |
| **A public RPC endpoint** | learn our IP and which addresses we ask about | learn anything else — we send one header, no cookies, no API key, no client id (ADR-015) |
| **The QNovaa history proxy** (⚠️ default path for incoming history since ADR-020 — ON by default) | learn our IP + address + chain when Activity is viewed | keep logs, set cookies, learn a wallet version/client id, or act as a general Etherscan relay (closed to `module=account` + `txlist`/`tokentx` only). Disable the feature ⇒ nothing is sent; or supply your own key ⇒ the proxy is bypassed entirely (ADR-020, A7) |
| **Etherscan** (only on the BYO-key override, or as the proxy's own upstream) | learn our IP + address; **with the user's own key it links both to a named Etherscan account** | learn anything else — no cookies (`credentials: 'omit'`), no client id, no wallet version (ADR-018/020, A7) |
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

### `framer-motion` — pinned **12.43.0** — UI, NOT crypto (onboarding tab only)
- **Used for:** the derivation rail on the create-wallet screens — the animation that explains
  BIP-39 entropy → words → one seed → ECDSA **and** ML-DSA-44 (phases.md 1.8.6). 🔒 New wallets
  are 24 words / 256-bit since ADR-029; the seed is the entropy ceiling for every derived scheme.
- **Why:** the product's central property — one seed covering both eras — was invisible at the
  moment users most want it explained, and a reasonable person reading twelve words assumes they
  are the post-quantum part. Founder-approved 2026-08-04 over a CSS-only build.
- 🔒 **Touches no key material.** `DerivationRail` receives a stage name and a word count. The bit
  pattern it renders is **decorative and generated locally** — never the real entropy, never the
  seed. Passing the real values in to make it "authentic" would put key material in the DOM of the
  highest-value screen in the product (PD-1). The component header says so.
- 🔒 **Never in the popup bundle.** It is imported only by `CreateFlow`/`ImportFlow`, which only the
  full-tab onboarding renders. Measured: popup 138.8 → 138.2 kB (unchanged); onboarding 10.4 →
  130.9 kB raw / 42.2 kB gzip, paid once on install.
- 🔒 **CSP-safe, verified empirically:** `grep -rE '\beval\(|new Function\(' apps/extension/dist`
  is clean, so `script-src 'self' 'wasm-unsafe-eval'` is not relaxed.
- ⚠️ **Reduced motion is NOT inherited.** `styles.css`'s `prefers-reduced-motion` block kills CSS
  `animation`/`transition` with `!important`, but Framer writes inline styles and ignores it.
  Every animated node calls `useReducedMotion()` and renders its resting state instead. Any future
  Framer usage must do the same — the CSS safety net does not cover it.
- **Audit status:** widely used; no independent audit. Acceptable because it touches no secret.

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

### ✅ Curated token addresses (task 1.5.4) — VERIFIED 2026-07-16 (was: founder must verify)
`core/tx/tokens.ts` ships a per-chain curated list. 🔒 Testnet (97) is EMPTY — no invented
addresses; testnet tokens are added by address with an on-chain symbol/decimals fetch + user
confirm. Mainnet (56) ships QNC (from product.md §7.5) + USDT/USDC at their canonical BSC addresses
(both 18-decimal on BSC); Ethereum (1) and Polygon (137) ship USDT/USDC as read-only holdings. A
wrong token address is a fund-loss bug. Custom tokens read decimals from chain, never assumed.

**Verification (2026-07-16, before mainnet became reachable via 1.8.5):** every mainnet entry was
read back from BSC mainnet with `eth_call` — `symbol()`, `name()`, `decimals()` — and all four
matched what the constant claimed.

**⚠️ RE-VERIFIED 2026-08-18 (task 1.11.1), and the list changed.** BUSD was **dropped** from the
defaults (sunset — a dead stablecoin must not look live), and Ethereum + Polygon entries were added.
Every address below was read back from its own chain: `getCode` non-empty, `symbol()` and
`decimals()` matching the registry exactly.

| Chain | Claims | On-chain `symbol()` | `decimals()` |
|---|---|---|---|
| BSC 56 | QNC `0xaB97…9d25` | `QNC` | 18 |
| BSC 56 | USDT `0x55d3…7955` | `USDT` | 18 |
| BSC 56 | USDC `0x8AC7…580d` | `USDC` | 18 |
| ETH 1 | USDT `0xdAC1…1ec7` | `USDT` | **6** |
| ETH 1 | USDC `0xA0b8…eB48` | `USDC` | **6** |
| Polygon 137 | USDT `0xc213…8e8F` | **`USDT0`** | 6 |
| Polygon 137 | USDC `0x3c49…3359` | `USDC` | 6 |
| Polygon 137 | USDC.e `0x2791…4174` | `USDC` | 6 |

🔒 **Decimals are not uniform across chains.** USDT is 18 on BSC and 6 on Ethereum and Polygon.
Assuming 18 for a 6-decimal token overstates a balance a trillionfold and mis-scales a transfer, so
every entry carries its own value and nothing defaults.

⚠️ **Polygon's Tether contract reports `USDT0`, not `USDT`.** The registry stores the symbol the
contract actually returns; `pnpm tokens:verify` asserts equality, so a "nicer" label would fail its
own verifier. The human-readable name lives in the `name` field.

⚠️ **Polygon carries two live contracts that both report `USDC`** — Circle-native (`0x3c49…`) and
bridged USDC.e (`0x2791…`). This is a real same-chain symbol collision, and the reason nothing
trust-bearing in this product may key on `symbol()`. Both are curated so a holder of either sees a
balance rather than a wrong `0.0`; only the native one is pinned, so someone holding neither is not
shown two identical-looking rows.

**This table is now machine-checkable.** `pnpm tokens:verify` re-reads every entry from chain and
fails on any disagreement. It deliberately sits outside `pnpm test` — a mocked RPC returns whatever
the mock was told to return, so only a real chain read can catch a typo'd-but-valid address, and CI
must not depend on public RPC availability.

The three stablecoin addresses additionally match the canonical BSC deployments. QNC was confirmed
by the founder in-session (it is our token; only the founder can attest to that, so this row rests
on that attestation, not on the chain read). The `name` field in `tokens.ts` for QNC reads
`'QNovaa'` where the contract says `'QNC'` — a friendly display label, not used in any math.

🔒 **What this check does NOT prove.** An on-chain `symbol()` is evidence, not proof: anyone can
deploy a contract that calls itself `USDT`, and a symbol match would look identical. What makes
these trustworthy is the address, cross-checked against the canonical deployments — not the string
the contract returns. Any FUTURE curated entry needs the same treatment: verify the address against
an independent source, and never let a matching symbol stand in for that.

### `@noble/post-quantum` — pinned **0.6.1** (🔒 testnet only; **ships in the store build**)

> **⚠️ Correction, 2026-07-31.** Earlier revisions of this section and of risk A6 said the PQ
> signers were "excluded from beta/store builds" behind a demo flag. **That was never true.**
> `signerRegistry` (`signers/registry.ts:18`) imports `MlDsaSigner` unconditionally, so ML-DSA is
> compiled into the shipped crypto worker today — verified by finding ML-DSA's modulus `8380417` in
> `dist/assets/crypto.worker-*.js`. No `VITE_DEMO_HYBRID` flag was ever implemented; it exists only
> as an unchecked [[phases]] checkbox. What is genuinely enforced is the **chainId gate**, not a
> build gate. ADR-022 makes the shipped posture explicit rather than leaving the doc wrong.
> *(The same check confirms the popup and onboarding bundles do NOT contain it — main-thread
> isolation holds.)*

- **Used for:** **one** signer today — the hybrid-PQ demonstration on BSC testnet. Its job is to
  *prove the `Signer` seam*: a PQ scheme radically unlike ECDSA slots in behind the same interface.
  - **ML-DSA-44, scheme `0x01`** (`MlDsaSigner`, `packages/core/src/signers/mldsa.ts`,
    [[phases]] 1.9.1, ADR-007) — signed **and verified locally, in the worker**.
    🔒 Never described as "verified on-chain."
  - **SLH-DSA-128s, scheme `0x02`** — ⬜ **NOT BUILT.** [[phases]] 1.9.2 is unchecked and there is
    no `SlhDsaSigner` file; `packages/core/src/signers/` contains only `ecdsa.ts`, `mldsa.ts`,
    `registry.ts` and `signer.ts`. **⛔ The plan is now DEAD, not pending.** ADR-021 proposed
    verifying on-chain via the poqeth SPHINCS+ verifier; the wire-compat check ran on 2026-08-03
    and came back **INCOMPATIBLE** — poqeth hashes with `keccak256` (no standardized parameter
    set), its `verify()` takes a pre-computed digest so `H_msg` is absent, and 🔒 it is **not
    MIT-licensed** (no LICENSE; all files `UNLICENSED`), which ADR-021 wrongly asserted. The gas
    check was never reached and is moot. See [[kat-result]]. **Nothing in this row protects
    anything today, and there is no scheduled path to it.**

  > ⚠️ **Correction, 2026-08-03 (audit).** The SLH-DSA row above previously described
  > `SlhDsaSigner` in the present tense as "verified on-chain by the poqeth SPHINCS+ verifier",
  > as though it existed. It does not, and never has. `phases.md` 1.9.2 was correct throughout;
  > this file was ahead of the code.
  >
  > 🔒 That direction of error is the dangerous one. A threat model is a description of defences
  > that **exist** — it is the first file a diligence engineer opens, and a control listed here that
  > is not in the build is worse than an undocumented one. This is the same class of defect as the
  > A6 correction below, in the same file, three days apart. **Before adding any row here, confirm
  > the file exists.**
- **Why:** a pure-TypeScript FIPS-204 / FIPS-205 implementation. It proves crypto-agility WITHOUT
  pulling liboqs-wasm (the production PQ path) forward, so the *production* audit surface is
  untouched. Being pure-JS it adds **no WASM and needs no CSP relaxation** — the popup
  `boundary.spec.ts` "no WebAssembly" assertion is unaffected. Adding `0x02` pulls in **no new
  dependency**: SLH-DSA ships in this same pinned package.
- **Blast radius in the shipped build:** the library is reachable only from PQ Lab (ADR-022), which
  (a) never touches a transaction, (b) signs an **EIP-191 personal-sign** digest, so its output is
  structurally incapable of being a valid transaction signature, (c) creates no account, descriptor
  or address, (d) is refused for any chain but `97` at three independent layers, (e) persists
  nothing, and (f) accepts **zero** popup-supplied input — the worker composes the message itself,
  so it is not a blind-signing oracle. The ECDSA fund-bearing path is untouched by all of it.
- **Params — in use:** ML-DSA-44 (128-bit security) — signature **2,420 B**, public key **1,312 B**,
  secret key 2,560 B; keygen deterministic in a **32-byte seed**. Signs deterministically
  (`extraEntropy: false`) so the flow is reproducible on screen.
- **Params — for the unbuilt 0x02 path**, recorded so the gas question has numbers to reason about:
  SLH-DSA-128s (128-bit security) — signature **7,856 B**, public key **32 B**, secret key 64 B;
  the small-signature variant, traded for slow signing (seconds, not milliseconds — if it is ever
  built, the UI must not appear hung).
- **Audit status:** not independently audited; **not FIPS-validated**. FIPS-204 (ML-DSA) and
  FIPS-205 (SLH-DSA) are final NIST standards, but this library is **not** a validated
  implementation of either. 🔒 Testnet only: both signers refuse any chainId but `97` at the core
  level (`mldsa.ts:52`), and the `PQ_DEMO` response schema pins `chainId` to the **literal** `97`,
  so a mainnet PQ frame is unrepresentable on the wire. Neither may **ever** reach a mainnet chain
  ID. Production PQ replaces them with liboqs-wasm **after** the third-party audit.
- **✅ RESOLVED 2026-08-03 — and it killed 1.9.2.** The wire-compat question above was answered by
  direct source inspection ([[kat-result]]): poqeth's verifier is **worse than "pre-final"** — it
  hashes with `keccak256` at all 8 call sites (zero `sha256`, zero SHAKE), so it matches **no**
  standardized parameter set, final or round-3; and its `verify()` consumes an already-computed
  digest, so the message-hashing step does not exist in the contract at all. Separately, it is
  **not MIT-licensed**. Signatures from this library cannot verify against it, and the on-chain
  half of the demo has no implementation path.
  **This library itself is fine and confirmed final FIPS-205**: 7,856 B signature, 32 B public key,
  48 B seed, and the FIPS-205 §10.2 context/domain separator is honoured — a signature made with a
  context fails to verify without it, which round-3 SPHINCS+ cannot reproduce (it has no context
  concept). Reproduce with `node tools/pq-kat/generate-vectors.mjs`.

### `@noble/hashes` — pinned **2.2.0** (SHAKE only, PUBLIC-key data only)
- **Used for:** `SHAKE256` and `SHAKE128`, in `pq/mldsa-onchain.ts` — expanding an ML-DSA-44
  **public** key into the form an on-chain verifier consumes (phases.md 1.9.6.1, ADR-026).
  `tr = SHAKE256(pk, 64)`; `ExpandA` rejection-samples a `SHAKE128` stream.
- **Why it was unavoidable:** no already-approved source provides SHAKE. WebCrypto has none;
  `ethers` has none; **`hash-wasm` offers SHA3 and Keccak but not SHAKE** — different padding, so
  not substitutable; and `@noble/post-quantum`'s `_crystals` XOF is nonce-domain-separated (tested:
  its output does not equal `SHAKE256(pk,64)`). 🔒 [[rules]] §1 forbids hand-rolling the primitive,
  correctly, so the remaining option was to declare this dependency. Founder-approved 2026-08-04.
- **Supply-chain exposure: effectively zero.** It is **already in the tree** as a direct dependency
  of the approved `@noble/post-quantum` 0.6.1, same vendor, same version line — its SHAKE code
  executes today every time PQ Lab runs. Declaring it adds a line to `package.json`, not code to
  `node_modules`. Pinned exact.
- 🔒 **Scope limit:** used ONLY on public-key material. No seed, no secret, no signing goes through
  it. This is why `pq/mldsa-onchain.ts` may live in core and be called from the main thread — see
  its header.
- **Audit status:** not independently audited. Same posture as `@noble/post-quantum`, and it falls
  inside the same crypto Phase 1 audit scope ([[product]] §6).

### `knip` 6.29.0 — dev-only, never shipped
- **Why:** ESLint cannot see dead **exports**. `no-unused-vars` reports unused *locals*, so five
  dead items passed `lint --max-warnings 0` for months and were only caught by a manual audit.
  Dead code has now recurred three times in this repo; the class needs a tool, not vigilance.
  `eslint-plugin-unused-imports` does not solve it (imports, not exports) and `ts-prune` is
  unmaintained. Runs in `pnpm gate`; config + allowlist rationale in `knip.jsonc`.
- **Version pin:** `6.29.0`, exact, root **devDependency**. Chosen over 6.31.0 (released 3 days
  before this commit) to stay clear of `pnpm-workspace.yaml`'s minimum-release-age policy without
  needing an exclude entry. +24 packages, all dev-only.
- **Supply-chain exposure:** none at runtime. It is not imported by any source file, is absent from
  `apps/extension/dist`, and `package-release.mjs` zips `cwd: dist` — so it cannot reach the
  artifact even by mistake. It is a build-time analyser, not a dependency of the wallet.
- **⚠️ Known scope limit, recorded rather than hidden:** in its default configuration knip does
  **not** flag dead re-export lines inside a barrel (`packages/core/src/index.ts`), because a
  barrel is a package's public entry. `pnpm knip:barrels` enables that check and currently reports
  ~40 such lines. Those are real findings, deliberately deferred. **A green `pnpm gate` is not
  evidence the barrels are clean.**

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
- **The PQ demo is testnet.** The umbrella claim is *"working hybrid PQ signing on testnet."* Per
  ADR-021 the two halves prove different things and their claims do not transfer:
  *"ML-DSA-44 hybrid signing, verified in-wallet"* (local) vs *"SLH-DSA post-quantum signature
  verified on-chain"* (BSC testnet). 🔒 **"ML-DSA verified on-chain" is false — never write it.**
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
- **Storage field-name scan** (`e2e/webauthn.spec.ts`): every field name at rest is checked
  against an exhaustive allowlist. A new field fails the test until justified.
- **Storage content audit** (`e2e/audit.spec.ts`, task 1.7.2.2 — the [[product]] success metric):
  create a real wallet, capture its real freshly-generated phrase, then assert that no fragment of
  it, and no seed/private-key hex pattern, appears anywhere in `chrome.storage`. Stronger than the
  field-name scan because it checks the *actual* secret, not a shape. Every needle is one that
  cannot occur inside base64 ciphertext by chance (a space, a quote+comma, or a 40+ hex run), so a
  hit is a genuine leak, never a flake. **Red = a secret shipped to disk. Treat as P0.**
- **Extraction sweep** (`packages/core/src/vault/security.test.ts`, 1.7.2.1): for every
  worker→popup response kind, a smuggled secret field is stripped by the schema; `MNEMONIC` is the
  one sanctioned carrier and keeps only `words`.
- **Protocol fuzz** (`security.test.ts`, 1.7.2.3): a bank of malformed frames (wrong types, missing
  fields, a number where a bigint is required, a string in the `CryptoKey` slot, symbols/functions)
  → the parsers throw *only* the typed `VaultProtocolError`, and never echo the raw payload.
- **Negative tests** for each 🔒 rule the code touches: a second mnemonic reveal is refused; a
  stripped envelope wrap fails authentication; `INIT` never unlocks; the worker rejects a sign
  request for a read-only chain (ETH/Polygon).
- **ESLint boundaries:** `@qnovaa/core/crypto` cannot be imported from the popup or background;
  `lint --max-warnings 0` makes that a hard CI failure.
- **Security gate** (`scripts/security-gate.mjs`, `pnpm gate`, task 1.7.1.2): a zero-dependency
  grep-gate that fails CI on `console.log` in `packages/core`, `dangerouslySetInnerHTML` anywhere,
  or a bare `any` with no reason comment. It matches code only (comments and string literals are
  stripped first) so it cannot be fooled by a banned word inside prose.
- **CI** (`.github/workflows/ci.yml`): on every push and PR — frozen-lockfile install, build,
  typecheck, lint, unit tests, the gate, `pnpm audit --audit-level=high`, and the full Playwright
  e2e (incl. the content audit) against a real Chromium.

## 5a. Accepted risks (pre-beta register)

These are known, deliberately-not-fixed limits — accepted with eyes open, not oversights. Each is
enforced-as-stated or bounded by an ADR; none is a licence to relax a 🔒 rule.

| # | Accepted risk | Why it is accepted | Bound / revisit trigger |
|---|---|---|---|
| A1 | **A compromised popup, after the user unlocks, can derive the KEK and open the envelope.** | WebAuthn PRF is a DOM API; the handle must live on the main thread. PRF/passphrase protect the *offline* attacker (stolen disk), which is the threat model we can actually beat (§2 limit 1). | Revisit if a signing-only enclave / hardware path becomes viable. A dApp provider (v1.1) must NOT widen this. |
| A2 | **JS zeroization is best-effort.** `arr.fill(0)` can't beat a copying GC; immutable strings (`Keyring.phrase`) can't be wiped. | Language limit, not a design flaw. The worker boundary *reduces* exposure (§2 limit 2). | Revisit only if we move key handling out of JS entirely. |
| A3 | **A compromised UI can still ask the user to approve a bad transaction.** | Simulation + plain-language previews are mitigation, not immunity (§2 limit 3). | Level-2 simulation is explicitly out of MVP; revisit post-beta. |
| A4 | **No defence against a future quantum computer for already-exposed public keys.** | ECDSA-only MVP by decision. The defence is the *migration path* (new `Signer` + descriptor byte), not this signature (§2 row 6). | The entire product thesis; revisit is the PQ rollout itself. |
| A5 | **Public RPC endpoints learn our IP and which addresses we query.** | Self-custody without running a node means trusting *some* endpoint; we minimise (one header, no cookies/API-key/client-id, ADR-015). | Revisit if a privacy-preserving RPC path (e.g. user-supplied node) is added. |
| A6 | **`@noble/post-quantum` is not FIPS-validated, and it SHIPS in the store build.** | Rewritten 2026-07-31 per its own instruction — the prior row claimed the PQ signers were excluded from store builds behind a demo flag, and that was **false**: `registry.ts:18` imports `MlDsaSigner` unconditionally, so ML-DSA has been in the shipped worker all along (modulus `8380417` present in `dist/assets/crypto.worker-*.js`) and no such flag was ever implemented. ADR-022 makes that posture deliberate and adds the UI path (PQ Lab). Accepted because the reachable path never touches funds: EIP-191 digest only (cannot be a valid tx signature), no account/address/descriptor minted, nothing persisted, no popup-supplied input, and refused for any chain but `97` at three layers — core signer, worker handler, and a response schema pinning the literal `97`. ECDSA remains the only thing that ever signs a transaction. | The production disclaimer stands until a validated implementation exists. 🔒 This row now rests on PQ Lab's *shape*, not on a build flag: if PQ signing is ever wired to a transaction path, an account, an address, or popup-supplied input, this row is void and must be re-argued before shipping. |
| A7 | **Incoming history is ON by default (ADR-020) and, by default, discloses your address to the QNovaa proxy.** | Reverses the ADR-018 off-by-default posture for a shipping-to-normal-users goal — recorded, not blurred. By default the wallet asks a QNovaa-hosted proxy (a stateless Cloudflare Worker) for transfers to your address; the proxy holds one shared Etherscan key server-side. What the proxy sees: your address + chain + IP. What it does NOT do: keep logs, set cookies, learn a wallet version, or accept anything but `module=account` + `action∈{txlist,tokentx}` for known chains (a **closed relay** — it cannot be turned into a general Etherscan key). Two privacy escape hatches are first-class and e2e-asserted: **disable** the feature (zero requests reach the network) or paste **your own** Etherscan key (routes direct to Etherscan, never through QNovaa). The client still ships **no** key (only a proxy URL — a URL is not a secret), so decision D's letter holds; ADR-020 documents the change to its spirit. | Tighten proxy CORS to the published extension id at store launch (the Worker is bound to `history.qnovaa.com`). Revisit with a privacy-preserving indexer. A dApp provider (v1.1) must NOT enable this implicitly. 🔒 This row is CANONICAL for the flow and the public disclosure at `https://qnovaa.com/privacy` is derived from it — if the two disagree, this row wins and the page is corrected, never the reverse. |
| A8 | **The user's Etherscan API key is stored in plaintext `chrome.storage`.** | It is not key material — PD1 enumerates that set (seed, mnemonic, entropy, private key, KEK, PRF output) and a rate-limit token is not in it, so PD2 ("everything persisted is ciphertext") does not reach it. Sealing it into the `VaultEnvelope` would force an ask-before format change + migration (a cross-product compatibility contract) for ~zero gain: an attacker holding a storage dump already holds your envelope, and the key is the least of your problems. Worst case is stolen rate-limit budget on a **free, user-revocable** key. Cleared on wipe. | Revisit if a general encrypted-preferences store lands (then move it there, no envelope change). |
| A9 | **Mainnet (56) is reachable, so a user can put REAL funds in a build whose red-team hour (1.7.5) is still outstanding.** | Stated rather than blurred: this is the one accepted risk where the downside is a user's money, not their privacy. It is accepted because (a) [[rules]] §1 and [[prd]] FR-5.3 always required mainnet to be *reachable by opt-in* — the alternative was not "safer", it was an unshippable Step 1.8; (b) testnet remains the default and the selection key is ABSENT until a deliberate choice is made, so no one arrives on mainnet by drift or by a parse bug (fail-closed read, ADR-019); (c) the confirm states plainly, at the moment of choice, that the build is pre-beta; (d) the curated mainnet token list — the fund-loss surface [[SECURITY]] §3 warned about — was verified on-chain first. 🔒 Before ADR-019 the ONLY guard was a UI const while the worker would sign for 56 on request; the opt-in is strictly *more* honest than what it replaced, not less. | Revisit gate: 1.7.5 red-team hour + 1.3 Touch ID matrix + 1.5.3 real-send record should ALL be discharged before mainnet is offered to anyone but the founder. Staged rollout ([[prd]] FR-5.3) must not widen while any remain open. |

## 5b. Red-team checklist — the manual hour (founder-owed)

The automated suite (§5) proves the invariants it was written to prove. The manual red-team hour
exists to find the ones nobody thought to write. Spend it *trying to get one secret byte out*, by
any route, and record the result. **Task 1.7 is not DONE until this is run and finds nothing.**

- [ ] **UI route** — anywhere in the popup/onboarding, is a mnemonic word, seed, or private key
      ever rendered outside the one-time backup screen? Is there any copy-to-clipboard for the
      phrase? (There must not be — [[rules]] §1.)
- [ ] **DevTools console** — with the vault unlocked, can you reach key material from the page
      context? Inspect React state / the zustand store — it must hold public data only.
- [ ] **`chrome.storage`** — dump `chrome.storage.local` by hand after create + a send. Grep it for
      the phrase you wrote down and for long hex runs. (This is what `e2e/audit.spec.ts` automates —
      the manual pass is the sanity check that the automation is testing the real thing.)
- [ ] **The worker** — from the popup, can you `postMessage` the crypto worker a crafted frame that
      makes it *reply* with anything secret? Try the extraction-sweep shapes by hand and off-script.
- [ ] **Forged frames** — send malformed / unexpected frames both directions. The worker must answer
      with a typed `ERROR`, never crash, never leak, never echo the payload.
- [ ] **The background service worker** — confirm it never receives key material and holds no
      serialized vault "for session persistence" (popup close must kill the keys).
- [ ] **URLs / route state** — no secret in a query string, fragment, or navigation state.
- [ ] **Logs / errors** — trigger failures; confirm no key material, PRF output, or request payload
      lands in a console line or an error string.

Record the date run, the build SHA, and "nothing found" (or file a P0). This hour is founder-owed,
alongside the 1.3 Touch ID hardware matrix and the real BSC-testnet send.

### ✅ Run record

| Field | Value |
|---|---|
| **Date** | 2026-08-04 |
| **Run by** | Founder |
| **Result** | **NOTHING FOUND** — all 8 checks above clean |
| **Artefact** | `release/qnovaa-0.1.0.zip` |
| **SHA-256 (as uploaded)** | `4134103cc98a163d996e24dbf1e4ecc9c28f164695dbcb56dcc4eff37b068c4b` |
| **dist content digest** | `7e47e95c1637af4849b7651b4ba60cf15d05a137f1c2ff409d795ef01d8d7e31` |
| **Source commit** | `6ff391a41035f79b3085388658405d61b4595d0d` (manifest v0.1.0) |

⚠️ **Why there are two hashes now (added 2026-08-04).** Re-running `pnpm release:package` produces a
**different zip SHA from identical code** — `zip` records timestamps, so the archive envelope
changes even when nothing inside it does. That happened during 1.9.6.1 and briefly made the record
above look stale. The **zip SHA identifies the upload**; the **dist content digest identifies the
code**, and is what actually carries the security claim. Recompute it with:

```bash
cd apps/extension/dist && find . -type f | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256
```

✅ **Verified 2026-08-04, after 1.9.6.1 added `@noble/hashes` + `pq/mldsa-onchain.ts`:** the
red-teamed commit `6ff391a` was rebuilt in a clean worktree and its dist digest is
`7e47e95c1637af4849b7651b4ba60cf15d05a137f1c2ff409d795ef01d8d7e31` — **identical** to HEAD's.
Tree-shaking excludes the new module and dependency because the extension does not reference them,
so the shipped bundle is unchanged and this record still applies. That is a measurement, not an
assumption; repeat it with `git worktree add --detach <dir> <commit>` before trusting it again.

⚠️ **SUPERSEDED FOR v0.1.1 (2026-08-04).** phases.md 1.8.6 changed the onboarding UI, so the dist
digest moved to `e8a7d1ffc2f6a3bac17768db184af6e09612b5ec58f3200093e8fa4f7020b037`. **The record
above covers v0.1.0 ONLY** — the artefact already submitted to the Web Store. 🔒 A fresh red-team
hour is owed before any v0.1.1 upload; the onboarding path is exactly where the mnemonic lives, so
this is not a formality.

🔒 If the content digest is unchanged, the red-team result still holds no matter how many times the
zip is rebuilt. If it changes, a new hour is owed — regardless of what the zip SHA says. Vite
content-addresses its asset filenames, so a changed bundle is also visible as a renamed asset.

The extension was reloaded at `chrome://extensions` before testing, confirming the hour ran against
v0.1.0 rather than a cached earlier snapshot.

🔒 **This record is bound to that SHA and does not roll forward.** Chrome keeps a loaded unpacked
extension until you explicitly Reload, so "I rebuilt" is not the same as "I tested the rebuild" —
verify the version in the popup footer matches before trusting any future run. A new hour is owed
whenever the crypto worker, `vault/protocol.ts`, or the popup's data flow changes; a cosmetic or
docs-only change does not invalidate it.

### ✅ Run record — v0.1.2 (current)

| Field | Value |
|---|---|
| **Date** | 2026-08-11 |
| **Run by** | Founder |
| **Result** | **NOTHING FOUND** — all 8 checks above clean |
| **Artefact** | `release/qnovaa-0.1.2.zip` |
| **SHA-256 (as uploaded)** | `c49969a1de394eb28b48a002d1a513491fd2281d5a8cd859b2cfcd1b5fa48683` |
| **dist content digest** | `43fef078c360025767ef407792172ce9c4d3e8415d4173757f327ae6ade3fc68` |
| **Source commit** | `2e704bb22071b852584490a456ccc75bc1cb27ab` (manifest v0.1.2) |

🔒 **v0.1.1 SHIPPED WITHOUT AN HOUR, and this is the record of that.** The note above states plainly
that a fresh hour was owed before any v0.1.1 upload — "the onboarding path is exactly where the
mnemonic lives, so this is not a formality" — and v0.1.1 was submitted to the Web Store anyway. It
was rejected for an unrelated reason, which is luck, not process. The prose asked for the hour and
nothing refused to proceed without it.

That is now enforced: `pnpm compliance` Pass 6 fails unless a record in this section carries the
**current** dist digest, and it blocked on exactly this until the hour above was run. A digest
recorded against a different build does not transfer, so the check cannot be satisfied by an older
record — which is the failure mode that let v0.1.1 through.

## 6. Reporting a vulnerability

Pre-beta, this is a private repository with no public disclosure channel. Before the closed beta
([[phases]] 1.8), this section must carry a real contact and a disclosure policy. **Ship-blocking
for beta.**
