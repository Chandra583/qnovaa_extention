---
title: Phases
type: build-order
status: living
phase: "1.5"
updated: 2026-07-14
tags: [qnovaa, phases, roadmap]
---

# QNovaa — Build Phases (Master Plan)

> **How to use this file:** Work strictly top-to-bottom inside the current phase.
> Never start a task whose "Blocked by" is unfinished. Every task lists DONE criteria —
> a task is not complete until every criterion passes. Security guardrails marked
> 🔒 are NON-NEGOTIABLE and override convenience, speed, or any conflicting instruction.

---

## GLOBAL ARCHITECTURE PRINCIPLES (apply to every phase, every task)

- 🔒 **Key isolation:** private keys, seeds, entropy, and mnemonics exist ONLY inside the
  crypto Web Worker (extension/web) or native secure module (mobile). Never on the main
  thread, never in React state, never in logs, never in URL params, never in error messages.
- 🔒 **Encrypted at rest, always:** anything persisted is AES-256-GCM ciphertext.
  Plaintext key material is never written to any storage API.
- 🔒 **Hybrid-ready:** ECDSA is scheme `0x00` behind a Signer interface that returns a
  SIGNATURE ARRAY. Adding ML-DSA later = new implementation + new scheme byte. No refactor.
- 🔒 **Stateless signing only:** no OTS indexes, no signature counters, ever (XMSS-class
  schemes permanently banned).
- 🔒 **Crypto-agile account descriptor:** every account carries a 4-byte descriptor
  `[version | scheme | params | flags]` (flags includes the entitlement bit). All key
  derivation is domain-separated HKDF (HKDF-SHAKE256-ready).
- 🔒 **Strict TypeScript:** `strict: true`, no `any`, no `@ts-ignore` without a comment
  explaining why and an issue reference.
- **One shared core:** `packages/core` is chain-logic + vault protocol and is UI-free.
  Extension, web, and mobile are thin shells around it.

### LOCKED DEFAULT DECISIONS (A–G) — change only if Jarvis overrides in writing
| ID | Decision | Locked default |
|----|----------|----------------|
| A | WebAuthn model | **Hybrid PRF:** try WebAuthn PRF extension for passwordless vault unwrap; fall back to passkey-gate + Argon2id(passphrase) when PRF unsupported |
| B | Session model | **Re-auth per popup open** (one biometric tap). No background session key. |
| C | Simulation depth | **Level 1:** eth_call revert check + gas estimate + ERC-20 calldata decode + unlimited-approval warning. Architected so Level 2/3 plug in. |
| D | RPC strategy | **Public endpoints** behind a `RpcProvider` abstraction with failover list per chain. Paid key can be swapped in via config later. |
| E | dApp provider (EIP-1193) | **OUT of MVP.** Content-script provider injection is v1.1, after beta starts. |
| F | CSP / WASM | `wasm-unsafe-eval` present from day one (Argon2 WASM). No other CSP relaxations, ever. |
| G | Beta distribution | **Chrome Web Store unlisted** + Sentry (errors only, no PII, no addresses) + in-popup feedback link. |

---
---

# PHASE 1 — CHROME EXTENSION MVP

Goal: a self-custody, passkey-first, worker-isolated wallet on BSC (transact) +
ETH/Polygon (read-only), shipped to a 100–500 user closed beta. ECDSA-active, hybrid-ready.

## Step 1.0 — Repository & tooling scaffold
**Blocked by:** nothing. This is the first code.

- [x] 1.0.1 Create pnpm workspace monorepo
  - [x] 1.0.1.1 Root: `pnpm-workspace.yaml` with `packages/*` and `apps/*`
  - [x] 1.0.1.2 `packages/core` — chain-agnostic wallet core (no React, no chrome.* APIs)
  - [x] 1.0.1.3 `apps/extension` — MV3 React app (depends on `@qnovaa/core`)
  - [x] 1.0.1.4 Shared root `tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`,
        `exactOptionalPropertyTypes`, `noImplicitOverride`
- [x] 1.0.2 Tooling
  - [x] 1.0.2.1 Vite + CRXJS (`@crxjs/vite-plugin@latest`) in `apps/extension`
  - [x] 1.0.2.2 ESLint (typescript-eslint strict) + Prettier; CI-enforced
  - [x] 1.0.2.3 Vitest at root; Playwright in `apps/extension` (loads unpacked build)
  - [x] 1.0.2.4 `.env.example` with RPC URL placeholders only — 🔒 never secrets in repo
- [x] 1.0.3 Manifest V3 baseline (`apps/extension/manifest.json`)
  - [x] 1.0.3.1 `manifest_version: 3`, action popup, background service worker (module)
  - [x] 1.0.3.2 Permissions: `storage` only. 🔒 No `tabs`, `scripting`, `<all_urls>` in MVP (E: dApp provider is out)
  - [x] 1.0.3.3 CSP: `script-src 'self' 'wasm-unsafe-eval'; object-src 'none'` (F)
- **DONE when:** `pnpm build` produces a loadable unpacked extension showing a placeholder
  popup; lint, typecheck, and a trivial Vitest test pass in CI.

## Step 1.1 — Process architecture & vault message protocol
**Blocked by:** 1.0

- [x] 1.1.1 Define the three execution contexts and their contracts
  - [x] 1.1.1.1 Popup (React): UI only. Spawns the crypto worker. Holds zero secrets.
  - [x] 1.1.1.2 Crypto Worker (spawned BY the popup — MV3 service workers cannot reliably
        own Web Workers): all key material, all signing, all KDF. Dies with the popup —
        keys evaporate (this is a feature; supports decision B).
  - [x] 1.1.1.3 Background service worker: message router + non-secret app state only
        (network selection, pending tx watch via chrome.alarms). 🔒 Never receives key material.
- [x] 1.1.2 Typed message protocol in `packages/core/src/vault/protocol.ts`
  - [x] 1.1.2.1 Discriminated union of request/response types (`VaultRequest`, `VaultResponse`);
        every request has an `id` for correlation and a timeout
  - [x] 1.1.2.2 🔒 Response types are structurally incapable of carrying raw secrets:
        no field may contain seed/privkey bytes; signatures, addresses, pubkeys only
  - [x] 1.1.2.3 Zod (or hand-rolled) runtime validation on BOTH sides of postMessage
- [x] 1.1.3 Worker lifecycle
  - [x] 1.1.3.1 Auto-lock timer inside worker (config, default 5 min idle) → zeroizes memory
  - [x] 1.1.3.2 Explicit `LOCK` message; popup `beforeunload` best-effort lock
  - [x] 1.1.3.3 Zeroization helper: overwrite Uint8Arrays before release (best-effort in JS, do it anyway)
- **DONE when:** popup ⇄ worker round-trip demo message passes typed validation; worker
  auto-locks after idle in a manual test; unit tests cover protocol validation rejects malformed frames.

## Step 1.2 — Crypto vault core (packages/core)
**Blocked by:** 1.1

- [x] 1.2.1 Key derivation module
  - [x] 1.2.1.1 Argon2id via `hash-wasm` INSIDE the worker (m=64MB, t=3, p=1 baseline;
        calibrate to ~500ms on mid hardware; parameters stored alongside ciphertext for future tuning)
  - [x] 1.2.1.2 HKDF (WebCrypto) with domain-separation labels:
        `qnovaa/v1/vault-key`, `qnovaa/v1/scheme/0x00/account/{index}` — label format
        documented in code so HKDF-SHAKE256 swap in v2 is mechanical
  - [x] 1.2.1.3 Master-seed → per-scheme keypair derivation function keyed by descriptor scheme byte
- [x] 1.2.2 Encryption module
  - [x] 1.2.2.1 AES-256-GCM via WebCrypto; fresh 96-bit IV per encryption; IV+salt+params+ciphertext
        packed into a versioned envelope (`VaultEnvelope v1`)
  - [x] 1.2.2.2 🔒 Envelope integrity: AAD binds envelope version + descriptor
  - [x] 1.2.2.3 Property tests: decrypt(encrypt(x)) === x; any flipped bit fails authentication
- [x] 1.2.3 Account descriptor (4 bytes)
  - [x] 1.2.3.1 `[version:1][scheme:1][params:1][flags:1]`; scheme `0x00` = ECDSA-secp256k1;
        flags bit0 = entitlement/premium; encode/decode + exhaustive unit tests
  - [x] 1.2.3.2 Descriptor stored per account in vault metadata AND returned with every address
- [x] 1.2.4 Signer interface (THE hybrid seam)
  - [x] 1.2.4.1 `interface Signer { scheme: SchemeId; getAddress(): Promise<string>;
        sign(request: SignRequest): Promise<SignatureBundle> }` where `SignatureBundle`
        is an ARRAY of `{scheme, bytes}` — length 1 for ECDSA today
  - [x] 1.2.4.2 `EcdsaSigner` implementation wrapping ethers v6 (SigningKey inside worker only)
  - [x] 1.2.4.3 Signer registry keyed by descriptor scheme byte (adding ML-DSA later = registry entry)
- [x] 1.2.5 Keyring
  - [x] 1.2.5.1 Generate: entropy (crypto.getRandomValues, 128/256-bit) → BIP-39 mnemonic
        via ethers `Mnemonic` — 🔒 generated and held ONLY inside the worker
  - [x] 1.2.5.2 Import: mnemonic validation (checksum), normalization (NFKD), same worker-only rule
  - [x] 1.2.5.3 HD derivation m/44'/60'/0'/0/i via ethers `HDNodeWallet`
  - [x] 1.2.5.4 Vault persistence: encrypt keyring envelope → `chrome.storage.local` (adapter
        interface so web/mobile swap storage backends)
- **DONE when:** full unit suite green incl. KAT-style fixed-vector tests for derivation
  (same mnemonic → same addresses as MetaMask/ethers reference), envelope property tests,
  descriptor round-trip; zero crypto code imported on the main thread (enforced by an ESLint boundary rule).

## Step 1.3 — WebAuthn passkey auth (decision A: hybrid PRF)
**Blocked by:** 1.2

- [x] 1.3.1 Registration flow
  - [x] 1.3.1.1 `navigator.credentials.create()` platform authenticator, resident key,
        with `prf` extension requested
  - [x] 1.3.1.2 Detect PRF support in the result; store `{credentialId, prfSupported}` (public metadata)
- [x] 1.3.2 PRF path (when supported)
  - [x] 1.3.2.1 PRF output → HKDF → KEK; KEK wraps the vault key (wrapped key stored;
        KEK never stored) → true passwordless unlock
  - [x] 1.3.2.2 🔒 Passphrase (Argon2id path) is ALWAYS also set up as recovery — PRF-wrapped
        and passphrase-wrapped copies of the same vault key coexist
- [x] 1.3.3 Fallback path (no PRF)
  - [x] 1.3.3.1 Passkey assertion = auth gate; vault key unwrap via Argon2id(passphrase)
- [x] 1.3.4 Unlock UX (decision B)
  - [x] 1.3.4.1 Every popup open: `credentials.get()` → unwrap → keys live in worker until
        popup closes or idle-lock fires
  - [x] 1.3.4.2 Failure states: no credential / user-cancel / authenticator removed → clear
        error + passphrase fallback screen
- **DONE when:** manual matrix passes on (a) PRF-capable Chrome profile, (b) PRF-absent
  authenticator → fallback; wrapped-key envelopes verified in storage; no PRF secret or KEK
  ever leaves the worker (code-reviewed against protocol types).

## Step 1.4 — Wallet create / import UX + mandatory backup verification
**Blocked by:** 1.3

- [x] 1.4.1 Onboarding routes (popup React): Welcome → Create | Import
- [x] 1.4.2 Create flow
  - [x] 1.4.2.1 Passkey registration (1.3) → worker generates mnemonic → display ONCE for
        writing down. 🔒 Render from a short-lived worker grant; not kept in React state
        beyond the screen; cleared on navigation; copy-to-clipboard intentionally NOT offered
  - [x] 1.4.2.2 🔒 MANDATORY backup verification: user re-enters 3 randomly chosen word
        positions; receive address & receive screen stay LOCKED until verification passes
  - [x] 1.4.2.3 On verify success: persist encrypted vault, mark `backupVerified=true`
- [x] 1.4.3 Import flow: 12/24-word entry with per-word validation against BIP-39 list,
      checksum check in worker, same passkey setup, `backupVerified=true` implied
- [x] 1.4.4 Reset path: "wipe wallet" with double confirmation + type-to-confirm; clears
      storage envelope + credential metadata
- **DONE when:** Playwright e2e: create → forced backup quiz → receive unlocks; import of a
  known test mnemonic yields expected address 0; refusing the quiz keeps receive locked
  across popup reopen.

## Step 1.5 — Send/receive BNB + BEP-20 on BSC
**Blocked by:** 1.4

- [x] 1.5.1 RPC layer (decision D) in `packages/core/src/rpc/`
  - [x] 1.5.1.1 `RpcProvider` interface + failover list (official BSC, publicnode, llamarpc);
        health-check + rotate on error/timeout; per-chain config
  - [x] 1.5.1.2 🔒 No user-identifying data in RPC requests beyond what JSON-RPC requires
- [x] 1.5.2 Receive screen: address display + QR (`qrcode`), descriptor-aware (shows scheme
      badge — future-proofs UI for PQ accounts); gated on `backupVerified`
- [x] 1.5.3 Send flow — native BNB
  - [x] 1.5.3.1 Recipient input: EIP-55 checksum validation; warn on non-checksummed;
        ENS explicitly out of scope for BSC MVP
  - [x] 1.5.3.2 Amount + fee: `eth_estimateGas`, EIP-1559-style fields where BSC supports,
        legacy gasPrice fallback; max-amount helper accounting for fee
  - [x] 1.5.3.3 Nonce management: `getTransactionCount('pending')` + local pending-tx ledger
        in background SW to prevent nonce collisions on rapid sends
  - [x] 1.5.3.4 Sign in worker via Signer interface → `eth_sendRawTransaction` → pending
        watcher (background alarms) → confirmed/failed state in UI
- [x] 1.5.4 Send flow — BEP-20
  - [x] 1.5.4.1 Token registry: curated JSON (USDT, USDC, BUSD, QNC prefilled) + custom
        token add by contract address (symbol/decimals fetched, user confirms)
  - [x] 1.5.4.2 `transfer(address,uint256)` calldata built in core; decimals-safe amount math
        (bigint only — 🔒 never floating point for value math)
  - [x] 1.5.4.3 Persist the user's added tokens as sticky Send-screen chips — ADDED 2026-07-21 by
        founder instruction. Until now a custom-added token lived only in React state and vanished on
        popup close / network switch. New per-chain adapter `settings/tokens.ts` (mirrors network.ts:
        pure read, fail-closed, plaintext = public data). 🔒 NO invented address — every entry came
        from the user pasting a contract `fetchToken` then read from chain; a stored entry is
        re-validated (EIP-55 checksum + decimals ∈ [0,36]) on read, dropped if malformed, so a
        tampered address can never surface as a sendable chip. Per-chain keying keeps mainnet QNC off
        testnet; cleared on wipe. e2e: a seeded token shows as a chip on testnet; wipe clears the store.
- [x] 1.5.5 Transaction preview & simulation (decision C: Level 1)
  - [x] 1.5.5.1 `eth_call` dry-run: surface revert + decoded revert reason
  - [x] 1.5.5.2 Calldata decoder: recognize `transfer`/`approve`/`transferFrom`;
        plain-language rendering ("Send 25 USDT to 0xAB…12")
  - [x] 1.5.5.3 🔒 Unlimited-approval detection: `approve(x, MaxUint256-ish)` → explicit
        red warning ("allows this contract to spend ALL your USDT, forever") + require
        extra confirmation tap; offer exact-amount alternative
  - [x] 1.5.5.4 EIP-712 typed-data display component (structured, human-readable) — **built now,
        deliberately NOT wired**; architecture leaves a slot for Level 2/3 simulation.
        ⚠️ **Re-scoped 2026-08-03 (audit).** This previously read "built now, **used for typed-data
        signing**" — which was false, and the box was checked on it. `popup/tx/TypedData.tsx` is
        imported by nothing, and it *cannot* be: no typed-data signing path exists anywhere in the
        codebase, because the dApp/EIP-1193 provider is OUT of MVP ([[rules]] §3, decision E). The
        component itself is correct and its own header says so; the checkbox was the untrue part.
        🔒 It stays checked because the deliverable — the display component — was built as specced.
        It becomes reachable when WalletConnect lands (2.4.1), and the same preview/simulation
        discipline then applies to typed data with no redesign. Until then it is a reserved slot,
        and any audit will correctly report it as unreferenced.
- [x] 1.5.6 Activity list: local tx history (storage adapter), status badges, explorer links (BscScan)
      ⚠️ OUTBOUND-ONLY by construction — `recordPending` is called only by the send flow, and
      `PendingTx` has no direction field. A received transfer moves the balance and shows no row.
      That surprised the founder on 2026-07-16 (0.005 BNB in from MetaMask); 1.5.7 addresses it.
- [x] 1.5.7 Incoming transfer history (opt-in) — ADDED 2026-07-16 by founder instruction, which
      reopens this step. Etherscan V2 unified API (`api.etherscan.io/v2/api?chainid=`),
      `action=txlist`. 🔒 Native transfers emit NO logs, so `eth_getLogs` cannot see them —
      `txlist` is the only route. Verified 2026-07-16 against the keyless `/v2/chainlist`:
      chainids 1, 56, 97, 137 are all served (97 = BNB Smart Chain Testnet, our default).
      CODE-COMPLETE — 1.5.7.5 (founder-owed) still gates the step's DONE record.
  - [x] 1.5.7.1 🔒 OFF by default; QNovaa ships NO API key — the user supplies their own free key
        in Settings (decision D holds: no keys in client code; no `VITE_` var, no `.env.example`
        line). Feature off ⇒ ZERO requests reach `api.etherscan.io` (e2e-asserted at the seam).
  - [x] 1.5.7.2 `packages/core/src/history/` — typed provider, injected fetch, main-thread only
        (ADR-014). Errors are typed and carry NO payload (never the key, URL, or address).
  - [x] 1.5.7.3 Merge with the local outbound ledger by hash in the shell; 🔒 the local label wins
        (txlist only knows native value — a BEP-20 send reads 0); a remote failure NEVER blanks
        the local list (`toActivity(pending, [])` is structurally total).
  - [x] 1.5.7.4 Settings route (toggle + user key) + a discoverability hint on Activity when off.
  - [ ] 1.5.7.5 Manual verification (founder) — with a REAL free Etherscan key on BSC testnet,
        receive tBNB from MetaMask and confirm a `+` row appears. Everything automated is stubbed
        at `page.route`, so this is the only thing that proves the live API's shape matches our
        parser. Record the tx hash. (Pairs with the 1.5.3 real-send record, which is also owed.)
- [x] 1.5.8 Incoming BEP-20 history (`action=tokentx`) — 1.5.7 covers native BNB ONLY. A user who
      receives USDT still sees no row until this lands. Tracked, deliberately not bundled (PD5).
      DONE 2026-07-21: `listTokenTransfers` added to the same `HistoryProvider`/`EtherscanHistoryProvider`,
      sharing ONE request builder with `txlist` (only `action` differs). New `TokenTransferTx` type —
      value in the token's OWN decimals (never wei), untrusted per-token metadata. 🔒 Token parsing is
      LENIENT (a poisoned airdrop row is skipped, not thrown — unlike strict native parsing) so one bad
      row can't hide real tokens. `toActivity` merges a third source, keyed `hash#token` so two tokens in
      one tx both show (hence `ActivityItem.id`); our own token sends dedupe to the local label. Boundary
      spec extended: worker excludes `tokentx`, popup includes it. e2e: inbound USDT shows `+25.0 USDT`.
- [x] 1.5.9 Gas fee on sent transactions in Activity — the list showed WHAT you sent but never what
      it cost. `reconcile` was fetching the receipt for status and discarding `gasUsed`; now it keeps
      it (`gasUsedWei`), and `send` records the tx's `gasPriceWei`. `toActivity`/`fromLocal` derive the
      fee (`gasUsed × gasPrice`) in the NATIVE coin — even for a token send — and render a quiet
      "Fee …" sub-line on our own outgoing rows once mined. Both ledger fields OPTIONAL → old rows and
      pending rows simply show no fee (no migration). No Etherscan key needed. Tests: ledger captures
      gasUsed; activity derives native fee (incl. token→native) and never fees received/pending rows;
      e2e asserts a mined send shows `Fee 0.000021 tBNB`. Received transfers untouched (still opt-in).
- [x] 1.5.10 Keyless, multi-chain incoming history via a QNovaa proxy (ADR-020, FOUNDER-APPROVED —
      REVERSES ADR-018 off-by-default). Normal users will never register for an Etherscan key, so
      receives were invisible. Fix: a stateless Cloudflare Worker (`history-proxy/`) holds ONE shared
      Etherscan V2 key server-side; the wallet calls the proxy (client ships only a URL, still no key).
      Incoming history is now ON by default; a user's own key remains an optional override that routes
      direct to Etherscan. Core: `EtherscanOptions.keyless` (empty key + proxy baseUrl, no `apikey`;
      direct-use empty-key backstop still throws). Settings default → `{enabled:true}`; corrupt blob
      still fails closed to OFF. Multi-chain: Activity aggregates all four chains (ETH/BSC/Polygon)
      like Balances, per-row symbol + explorer via `chainConfig(row.chainId)`. Privacy escape hatches
      (e2e-asserted): disable ⇒ zero requests; BYO key ⇒ `apikey` goes direct to Etherscan. Proxy is a
      closed relay (only `account`/`txlist`/`tokentx`), no logs, rate-limited + cached. DEPLOY is
      founder-run (`wrangler deploy` + `ETHERSCAN_KEY` secret; see `history-proxy/README.md`).
- [x] 1.5.11 🔒 BUGFIX (founder-reported 2026-07-28): a freshly created wallet showed the PREVIOUS
      account's sends as its own outgoing money. `qnovaa.tx.pending.v1` is ONE device-wide key and
      neither `listPending` nor `reconcile` filtered by account; `deriveDirection` falls through to
      'out' when neither party matches, so a stranger's tx rendered as this wallet's "−0.006 BNB".
      Fix: `address` is now a REQUIRED parameter on both (an optional filter is one somebody forgets),
      matched case-insensitively — `tx.from` is stored EIP-55 checksummed, and a strict `===` would
      hide the user's own send. `nextNonce` got the same treatment: a case-mismatched miss there
      returns a nonce already in flight, silently replacing a transaction. Second defect found in the
      same pass: `onWipe` cleared history settings, network, and tokens but NOT the ledger, so a
      wiped device kept the prior holder's hashes, counterparties, and amounts — a sharper footprint
      than the token chips already cleared for that reason (SECURITY.md A7/A8). Added `clearLedger`.
      ⚠ The two pre-existing `activity.spec.ts` tests were passing ONLY because of this bug — they
      seeded a hardcoded stranger's address against a randomly-generated wallet. Both corrected to
      seed the real address. 5 unit + 1 e2e regression test; filter mutation-verified.
- **DONE when:** on BSC TESTNET e2e — send tBNB and a test BEP-20 end-to-end from a fresh
  wallet; simulation blocks a deliberately reverting tx with readable reason; unlimited
  approval triggers the warning path; nonce ledger survives popup close/reopen mid-pending;
  **and (1.5.7)** with the feature OFF no request reaches `api.etherscan.io` (e2e-asserted);
  with a real key on BSC testnet (97) an inbound tBNB transfer from MetaMask appears as a `+`
  row within one poll; a rejected key leaves the local ledger rendered.

## Step 1.6 — Multi-chain read-only balances (BSC + Ethereum + Polygon)
**Blocked by:** 1.5

- [x] 1.6.1 Chain registry in core: chainId, RPC failover list, native symbol, explorer URL
- [x] 1.6.2 Balance service: native + ERC-20 balances; polling with backoff; cached last-known in
      storage (public data)
      ⚠️ **CORRECTED 2026-08-18.** This line read "via multicall3 where available" from the day it
      was ticked, and that was never true — there was no multicall anywhere in the repo until
      **1.11.3** built it, one `eth_call` per token until then. Recorded rather than quietly edited,
      because a ticked task making a claim that was never true is worse than an unticked one: it
      stops anyone looking. Backoff was likewise absent from the RPC layer until 1.11.3.
- [x] 1.6.3 Dashboard UI: per-chain grouping, chain badges, fiat estimate OPTIONAL and
      off by default (privacy: price API calls leak interest — if enabled, route through
      a single aggregate endpoint)
      <!-- Fiat DELIVERED 2026-07-28 (founder asked for USD display; asked for default-ON, chose
           default-OFF once the three docs saying otherwise were surfaced — no ADR or accepted-risk
           entry needed, FR-3.3 holds unchanged). `fiat-settings.ts` (OFF default, pure read — never
           writes, so webauthn.spec's exact-key-set assertion still holds; only a literal `true`
           enables). `prices.ts`: ONE aggregate CoinGecko call for every supported coin regardless of
           holdings, so the request shape discloses nothing; no API key; `credentials: 'omit'`.
           🔒 TESTNET HAS NO PRICE ENTRY — chain 97 is absent from PRICE_IDS by design, so no code
           path can attach a dollar figure to worthless tBNB on the DEFAULT network. That absence is
           the whole mechanism; there is deliberately no toggle for it.
           🔒 wei→USD stays in bigint (rules.md §1 bans float in value math) — the price is converted
           once to integer micro-dollars. Dust renders "<$0.01", never "$0.00" (predicate is wei>0,
           not micros>0 — a test caught the weaker version). Wipe clears the setting AND the cache.
           e2e pins BOTH halves: fiat OFF ⇒ ZERO price requests leave the machine; fiat ON ⇒ mainnet
           priced, testnet hero carries no value. 19 unit + 2 e2e. -->

- [x] 1.6.4 🔒 ETH/Polygon are READ-ONLY: send controls hidden + core refuses signing for
      chainId ∉ {BSC mainnet, BSC testnet} (defense in depth, tested)
- [x] 1.6.5 BEP-20 token balances on the dashboard (founder-requested 2026-07-28 — the dashboard
      listed native coins only, so a wallet holding USDT looked empty). Token set = `curatedTokens`
      + the user's own additions; 🔒 NOTHING discovers tokens by scanning, because trusting an
      indexer's view of "what you hold" is how airdropped scam tokens get a first-class row.
      🔒 A user entry cannot SHADOW a curated contract — curated decimals win, and decimals decide
      where the decimal point lands on a transfer (unit-tested with a 6-vs-18 spoof).
      🔒 TOKEN PRICES KEY OFF CONTRACT ADDRESS, NEVER SYMBOL. `symbol()` is attacker-controlled:
      anyone can deploy a "USDT" and have the user add it, and pricing by symbol would have the
      wallet vouch for a counterfeit with a real dollar figure. Only three verified BSC contracts
      are priced; everything else shows an amount and no value. QNC has no listing → no price.
      Their ids join the SAME fixed aggregate request, so the 1.6.3 no-disclosure property holds.
      🔒 `usdFromUnits` takes the token's decimals (assuming 18 overstates a 6-decimal balance a
      trillionfold). Active chain only — a 4-chain × N-token `balanceOf` fan-out on every open is
      what multicall3 is reserved for. One reverting contract is dropped, never fatal.
      Zero-balance curated tokens are hidden; user-added ones always show. 9 + 6 unit tests.
- **DONE when:** dashboard shows correct balances for a funded test address on all 3 chains;
  attempting a forged send message for ETH chainId is rejected by the worker with a typed error.

## Step 1.7 — Hardening, security tests, and pre-beta review
**Blocked by:** 1.6

- [x] 1.7.1 Static & boundary enforcement
  - [x] 1.7.1.1 ESLint boundary rule: `packages/core/crypto/**` importable ONLY by worker
        entry; CI fails otherwise  <!-- eslint no-restricted-imports + lint --max-warnings 0 in ci.yml; boundary.spec.ts proves the shipped artefact -->
  - [x] 1.7.1.2 grep-gate in CI: no `console.log` in core; no `any`; no `dangerouslySetInnerHTML`  <!-- scripts/security-gate.mjs, `pnpm gate` -->
- [x] 1.7.2 Security test suite
  - [x] 1.7.2.1 Attempt to extract secrets via every protocol message type → typed rejection  <!-- vault/security.test.ts extraction sweep -->
  - [x] 1.7.2.2 Storage snapshot audit test: after full e2e run, assert NOTHING in
        chrome.storage matches mnemonic words, seed hex, or privkey patterns  <!-- e2e/audit.spec.ts -->
  - [x] 1.7.2.3 Fuzz malformed postMessage frames (worker must never throw uncaught / leak)  <!-- vault/security.test.ts fuzz -->
- [x] 1.7.3 Dependency audit: `pnpm audit`, pin exact versions, `--frozen-lockfile` in CI;
      document every crypto-adjacent dep + why (audit-scope prep)  <!-- pnpm audit clean; ci.yml frozen-lockfile + audit --audit-level=high -->
- [x] 1.7.4 Threat-model doc `SECURITY.md`: contexts, trust boundaries, what compromise of
      each context yields, known accepted risks (e.g., compromised-renderer limits)  <!-- SECURITY.md §5/§5a/§5b -->
- **DONE when:** all suites green in CI; [[SECURITY]] reviewed; a manual "red-team hour"
  (try to get a secret out via UI/devtools/storage) finds nothing.
  <!-- ✅ STEP 1.7 IS DONE, 2026-08-04. All three criteria met: suites green (362 unit / 53 e2e,
       lint 0, gate ✓); SECURITY.md reviewed and corrected through the 2026-08 audit batch; and
       the red-team hour ran against qnovaa-0.1.0.zip (SHA 4134103c…) finding NOTHING. The record
       is in 1.7.5 below and in SECURITY.md §5b "Run record".
       ⚠️ Counts in this comment were stale (said 177 unit / 26 e2e) — corrected. -->
- [x] 1.7.5 Manual red-team hour (founder) — run SECURITY.md §5b checklist; record SHA + result
      ✅ **RUN 2026-08-04 by the founder. Result: NOTHING FOUND** — all 8 §5b checks clean.
      **Artefact:** `release/qnovaa-0.1.0.zip`
      **SHA-256:** `4134103cc98a163d996e24dbf1e4ecc9c28f164695dbcb56dcc4eff37b068c4b`
      **Source:** `6ff391a41035f79b3085388658405d61b4595d0d` · manifest v0.1.0
      Extension was **reloaded** at `chrome://extensions` before testing, so the hour ran against
      v0.1.0 and not the stale v0.0.1 snapshot Chrome had been holding earlier that morning.
      🔒 This record is build-specific by design. It does **not** transfer to a later build: any
      change to the worker, the vault protocol, or the popup's data flow requires a fresh hour.

## Step 1.8 — Closed beta distribution (decision G)
**Blocked by:** 1.7

- [ ] 1.8.1 Chrome Web Store unlisted listing: assets, privacy policy page on qnovaa.com,
      permissions justification text
- [x] 1.8.2 Sentry: errors only; 🔒 scrub addresses, tx hashes, and any 0x-prefixed strings
      in beforeSend; no session replay
      <!-- NO SDK (founder decision 2026-07-28). @sentry/browser installs breadcrumbs, global
           handlers, and session tracking that capture BY DEFAULT — compliance would have meant
           correctly switching features off on a vault-bearing surface (rules.md §1). Instead
           src/telemetry/report.ts builds the envelope as a literal: "errors only, no session
           replay" is a property of the code, and report.test.ts pins the event's closed key set.
           🔒 THE CRYPTO WORKER HAS NO REPORTING PATH — it holds the seed/KEK/privkeys, so its
           uncaught errors are the likeliest to embed them. boundary.test.ts enforces this
           statically (mutation-verified: adding the import fails the suite).
           🔒 scrub.ts strips 0x-runs AND bare 32+ char hex — a seed carries no 0x prefix, so a
           0x-only scrubber would ship one verbatim. Non-Error throws are reduced to typeof,
           never serialised. No manifest/CSP change (script-src does not gate fetch).
           21 unit tests. OUTSTANDING (founder-owed): set VITE_SENTRY_DSN, then confirm the
           Step 1.8 DONE-when — a thrown test error arriving in Sentry, PII-clean. Until the DSN
           is set no handlers are installed at all, which is how CI and local builds run. -->

- [x] 1.8.3 Feedback: in-popup link (form or Telegram/Discord invite) + version display
      <!-- Settings → About block. Version reads chrome.runtime.getManifest() — the SHIPPED value,
           not a build-time copy, so it cannot drift from what the store serves (ADR-003); e2e
           asserts the rendered string against the live manifest. Feedback is a plain outbound <a>
           (🔒 no widget/SDK — rules.md §1 bans third-party script on a vault-bearing surface),
           https-only, rendered verbatim with nothing of the wallet attached (SECURITY.md A7).
           config/app.ts + app.test.ts (10 unit) + e2e/about.spec.ts (3).
           OUTSTANDING (founder-owed, deployment input not code): set VITE_FEEDBACK_URL at build
           time — until then the About block shows the version alone and renders NO link, by
           design (a dead support link is worse than a visibly absent one). -->

- [x] 1.8.4 Release pipeline: version bump script, CHANGELOG, tagged build artifact,
      staged rollout to first 20 → 100 → 500 users
      <!-- scripts/version-bump.mjs (manifest.json leads per ADR-003; package.jsons follow; rewrites
           ONLY the version line so the hand-audited manifest stays diff-readable). 🔒 Refuses a
           dirty tree (a tag must point at what was built) and refuses Chrome-invalid versions —
           `0.1.0-beta.1` is NOT accepted by the Web Store, and finding that out at upload is the
           failure this prevents. Both guards verified to fire BEFORE any write.
           scripts/package-release.mjs verifies the SHIPPED BYTES, not the source: permissions ==
           [storage], exact audited CSP, no host_permissions/content_scripts/web_accessible_resources,
           no .env in dist/, dist-vs-source version match. Mutation-verified — all four fire and
           exit 1. Then zips to release/qnovaa-<version>.zip. Warns (non-blocking) on the 1.8.1
           gaps: no icons, no description, name still "(dev)".
           CHANGELOG.md (Keep a Changelog) + RELEASE.md runbook. `release/` gitignored.
           ⚠ FOUNDER DECISION OWED — staged rollout: 1.8.1 says UNLISTED, but unlisted does NOT
           enforce cohort size (anyone with the link installs; links get forwarded). Real 20→100→500
           gating needs PRIVATE visibility + a trusted-tester Google Group. RELEASE.md documents
           both and recommends private for a build that can move real money. -->

- [x] 1.8.6 **Onboarding derivation rail + scheme on the done screen** — ✅ DONE 2026-08-04.
      Answers the question a reasonable user asks at the twelve-word screen: *"is this the
      post-quantum part?"* It is not — the words are BIP-39. The rail shows the real chain
      (entropy → words → one seed → **ECDSA secp256k1** for the address **and ML-DSA-44** for
      PQ Lab), which is [[product]]'s "one seed, every era" made visible at the one moment the user
      is paying full attention. The done screen now names the scheme that actually derived the
      address (decoded from the descriptor, not hardcoded) and ends on **Open my wallet** instead
      of "you can close this tab".
      🔒 No cryptographic change whatsoever — presentation only.
      🔒 `DerivationRail` takes a stage name and a word count. Its bit pattern is DECORATIVE and
      generated locally; it never receives the real entropy or seed. Do not "improve" that.
      ⚠️ Three traps this had to route around, each of which fails silently:
      the rail must live OUTSIDE the phrase `<ol>` (`helpers.ts` reads `<li>` inner text, so
      anything inside corrupts every quiz in all 12 specs); the scheme badge must be a SIBLING of
      `[data-testid="address"]` (four webauthn assertions compare its `textContent` against the
      popup); and it persists nothing (two exact storage-key assertions plus a field allowlist).
      +1 e2e case asserting all three, so the next person cannot undo them by accident.
      Framer Motion 12.43.0, onboarding-tab only — popup bundle unchanged ([[SECURITY]] §3).
- [x] 1.8.5 Network selection & mainnet opt-in — ⚠️ BUILD THIS FIRST of the 1.8 tasks. Added
      2026-07-16: the DONE-when below has ALWAYS required "an explicit opt-in switch for mainnet",
      [[rules]] §1 and [[prd]] FR-5.3 both mandate it, and NO task ever delivered it — 1.8 was
      undeliverable as written. Found when the founder sent 0.005 BNB from MetaMask and the wallet
      could not show it: the funds were on BSC MAINNET (56), `DEFAULT_CHAIN_ID` is a hardcoded 97,
      and 56 was in no screen at all (not even read-only on the dashboard).
  - [x] 1.8.5.1 🔒 TESTNET STAYS THE DEFAULT ([[rules]] §1). Selection persists in
        `qnovaa.network.v1`; the key is ABSENT until the user opts in and a missing/corrupt value
        reads as 97 (fail closed). Reading NEVER writes — `e2e/webauthn.spec.ts` asserts the exact
        storage key set, and that test is right to.
  - [x] 1.8.5.2 Settings network selector; 🔒 choosing mainnet requires an explicit confirm that
        says plainly it moves REAL money in a pre-beta build (1.7.5 red-team hour still owed).
        Switching back to testnet is immediate — leaving mainnet is never the risky direction.
  - [x] 1.8.5.3 Dashboard shows ALL chains (active as hero, rest read-only) so funds are never
        invisible again. 🔒 Fix the read-only badge: it keys off `isSignCapable`, which is TRUE for
        56 — mainnet would render as spendable when it is not. The truthful predicate is
        "is this the active chain".
  - [x] 1.8.5.4 🔒 `SendFlow` seeds curated tokens in a `useState` INITIALIZER — remount on switch
        (`key={chainId}`) or mainnet's QNC/USDT/USDC/BUSD chips linger onto testnet, where those
        addresses are meaningless. [[SECURITY]] calls a wrong token address a fund-loss bug.
  - [x] 1.8.5.5 Surface the network toggle on the WALLET screen — ADDED 2026-07-21 by founder
        instruction ("a toggle to test"). The selector existed only in Settings, two navigations away.
        Extracted the Settings switch (Active badge + Testnet/Mainnet + the 🔒 mainnet-confirm) into a
        shared `settings/NetworkToggle.tsx`, rendered by BOTH Settings and the wallet screen — ONE
        implementation of the confirm, so it cannot drift. 🔒 ADR-019 held: switching TO mainnet still
        routes through the confirm (nothing written until confirmed); leaving mainnet is instant. The
        balance hero updates in place (BalancesPanel derives from the `activeChainId` prop, no remount).
        e2e: switch straight from the wallet screen, confirm-gated, persists across reopen.
- **DONE when:** v0.1.0 installable from unlisted listing by an invited tester; a thrown
  test error appears in Sentry with no PII; beta runs on TESTNET by default with an explicit
  opt-in switch for mainnet (**1.8.5** — the task that criterion always needed).

## Step 1.9 — PARALLEL TRACK: investor testnet hybrid demo
**Blocked by:** 1.2 (needs Signer interface only). Runs alongside 1.5–1.8. NOT part of beta build.

> ⚠️ **Scope corrected 2026-07-31 (ADR-021).** This step originally assumed a "prebuilt Dilithium
> verifier contract" for on-chain ML-DSA. **No such contract exists publicly** — poqeth (the MIT
> reference library) covers W-OTS+/XMSS/SPHINCS+/MAYO, and EIP-8051's ML-DSA precompile is a Draft
> with no network. So the two halves are now split by what each can honestly prove:
> **ML-DSA-44 (0x01) is signed and verified LOCALLY; SLH-DSA-128s (0x02) is verified ON-CHAIN.**

- [x] 1.9.1 `MlDsaSigner` (ML-DSA-44 via `@noble/post-quantum`) registered as scheme `0x01`
      behind the SAME Signer interface — proves the seam.
      🔒 Claim language: **"ML-DSA-44 hybrid signing, verified in-wallet."** Local signing + local
      verification in the worker. NEVER "ML-DSA verified on-chain."
- [x] ⛔ 1.9.2 **DROPPED 2026-08-03 (FOUNDER DECISION, ADR-025).** Not deferred — closed. The
      on-chain PQ verification leg is out of the MVP entirely; QNovaa's PQ story is **PQ Lab**
      (1.9.5), and the sanctioned claim is "ML-DSA-44 hybrid signing, **verified in-wallet**".
      Scheme `0x02` stays a reserved descriptor byte with no implementation and no scheduled work.
      🔒 Never claim ANY PQ scheme is "verified on-chain" — this is now permanent for the MVP, and
      reversing it needs a new ADR *plus* a verifier that is standards-conformant AND licensed.
      Box ticked because the task is RESOLVED, not because it was built. The evidence:
      **⛔ the poqeth premise is dead. See [[kat-result]].**
      Check (1) below was run on 2026-08-03 and came back **INCOMPATIBLE**: poqeth's verifier
      hashes with `keccak256` (8 call sites, zero `sha256`, zero SHAKE), so it implements no
      standardized FIPS-205 *or* round-3 parameter set; its `verify()` takes a pre-computed digest
      and never uses the randomizer, so `H_msg` is absent entirely; and 🔒 it is **not MIT** —
      no LICENSE, every file `SPDX-License-Identifier: UNLICENSED`, i.e. all rights reserved.
      Check (2), gas, was **never reached** and is now moot.
      `@noble/post-quantum` 0.6.1 **is** final FIPS-205 (confirmed) — the wallet side was fine.
      **This task cannot be completed as written.** Re-scope options are in [[kat-result]];
      none started, the choice is the founder's. 🔒 Until one is chosen and given its own ADR,
      "SLH-DSA verified on-chain" may not be claimed anywhere.
      <details><summary>Original task text (superseded, kept as record)</summary>

      `SlhDsaSigner` (SLH-DSA-128s, scheme `0x02`) + minimal ERC-4337 path on BSC TESTNET using the
      poqeth SPHINCS+ verifier — https://github.com/ruslan-ilesik/poqeth. Simple account contract
      whose `validateUserOp` calls it; public bundler (Pimlico/testnet) acceptable.
      Two checks BEFORE any contract work: (1) wire compat — prove poqeth accepts a final FIPS-205
      signature, not just round-3 SPHINCS+; (2) gas — ~7.8 KB signatures, cost unresolved.
      </details>
- [x] ⛔ 1.9.3 **DROPPED 2026-08-03 with 1.9.2 (ADR-025).** Its local ML-DSA half was already
      superseded by **1.9.5** (PQ Lab); its on-chain SLH-DSA half is dropped. Nothing remains.
      (⚠️ the `VITE_DEMO_HYBRID` flag premise was struck separately — ADR-022.)
      — ML-DSA-44 signature (2,420 B) verified **locally, in-wallet**
      — SLH-DSA-128s signature (~7.8 KB) verified **on-chain on BSC testnet**, with the testnet
        BscScan link for the on-chain verify.
      UI must label which is which; the two are not interchangeable.
- [x] 1.9.4 🔒 Guardrails (**AMENDED 2026-07-31 ADR-022; RE-SCOPED + CLOSED 2026-08-03 ADR-024**).
      ⚠️ The original "demo flag excluded from beta/store builds" clause is **struck** — it was
      never implemented (no `VITE_DEMO_HYBRID` exists) and it was never true (`registry.ts:18`
      imports `MlDsaSigner` unconditionally, so ML-DSA has shipped in the crypto worker since
      1.9.1). The guard is the **chainId gate**, not a build gate. See ADR-022.
      **Re-scoped to three criteria, each closed by a named test rather than by assertion:**
      - **(a) PQ Lab is present in the build users actually install** — not behind a flag.
        Proof: `e2e/pqlab.spec.ts` drives the demo through Playwright against `apps/extension/dist`,
        i.e. the same artifact `pnpm release:package` zips. If it were flag-gated out, the e2e
        would fail rather than silently skip.
      - **(b) PQ signing reaches messages only, never an account or a transaction.**
        Proof: `packages/core/src/keyring/keyring.pq-account-ban.test.ts` (ADR-024) — smuggling a
        scheme argument into `deriveAccount` still yields an ECDSA descriptor, and
        `signerForScheme` mints no descriptor and no address. Plus `demo/pqlab.test.ts` for the
        EIP-191 message shape, whose digest is structurally not a transaction hash.
      - **(c) The core refuses mainnet for scheme `0x01`.**
        Proof: `signers/mldsa.test.ts` — "🔒 refuses to sign for mainnet (56) and read-only chains
        (1, 137)", matching `/testnet \(97\) only/`.
      🔒 **(c) covers `0x01` ONLY, deliberately.** An earlier draft of this criterion said
      "`0x01`/`0x02`". There is no `SlhDsaSigner` — `signers/registry.ts` registers `0x00` and
      `0x01` and nothing else — so there is no code path that could sign for `0x02` on any chain,
      and claiming a mainnet refusal for it would be asserting a guarantee that no test covers and
      no code implements. When `0x02` is built (1.9.2), it must land WITH its own chainId-gate
      test, and this criterion must be widened in the same commit.
- [ ] **1.9.6 ERC-4337 post-quantum transaction path — BSC TESTNET (ADR-026, founder-approved
      2026-08-04).** The first time a PQ signature controls value in this product. Supersedes the
      *scope* of ADR-025; 1.9.2/1.9.3 stay closed as specified against poqeth.
      **Unblocked by evidence, not optimism** ([[zknox-eval]]): our `@noble` ml_dsa44 signature
      verifies against ZKNOX's NIST-standard `ZKNOX_dilithium.sol` at **8,102,658 gas**, with a
      tampered-signature test rejecting; BSC-testnet block limit measured at 100,195,405.
  - [x] 1.9.6.1 **ML-DSA public-key expansion in TypeScript.** ✅ DONE 2026-08-04 —
        `packages/core/src/pq/mldsa-onchain.ts` + 8 KAT tests. 1,312-byte raw pk →
        `PubKey{aHat, tr, t1}` (NTT-domain Â, `tr = SHAKE256(pk,64)`, `t1` scaled by 2^d then NTT).
        Matches ZKNOX's Python **byte-for-byte**, and a key expanded by this TypeScript verifies
        against their Solidity at **8,097,443 gas** with a tampered-signature test rejecting.
        🔒 NIST path only — SHAKE128/256. Their `pk_for_eth()` DEFAULTS to Keccak (ETHDilithium);
        a key expanded that way fails verification with **no diagnostic**.
        ⚠️ Two encoding traps found and fixed here, both silent: `compact_256` packs
        **LSB-first** (first coefficient in the LOW 32-bit lane — packing MSB-first yields a
        well-formed key the verifier rejects with no explanation); and `ExpandA`'s seed is
        `ρ ‖ byte(column) ‖ byte(row)`, column first.
        Needed `@noble/hashes` 2.2.0 — no approved source has SHAKE ([[SECURITY]] §3).
  - [ ] 1.9.6.2 Deploy `ZKNOX_dilithium` to BSC testnet; **pin the address** and assert it in a
        test. 🔒 `ZKNOX_ethdilithium` is a non-standard-hash sibling — a silent swap would forfeit
        the FIPS-204 claim while still appearing to work.
  - [ ] 1.9.6.3 UserOp builder in `tx/userop.ts`, **beside** `sign.ts` — `signIntent` untouched.
        2D EntryPoint nonce, bundler RPC, `eth_getUserOperationReceipt`.
        **Partially landed 2026-08-04** (+16 tests) — `tx/userop.ts`:
        ✅ `UserOperation` type for **EntryPoint v0.7 `PackedUserOperation`** (Kohaku's account
        imports it; v0.6's unpacked struct hashes differently and would be rejected silently).
        ✅ `getUserOpHash` — 🔒 KAT against the **LIVE BSC-testnet EntryPoint**
        (`0x0000000071727De22E5E9d8BAf0edAc6f37da032`, 16,035 bytes), not against a paper reading.
        ✅ `encodeNonce` — 2D `key ‖ sequence`. 🔒 NOT `eth_getTransactionCount`; `ledger.ts`'s
        nonce logic does not apply and must not be reused.
        ✅ `encodeHybridSignature` — `abi.encode(bytes,bytes)`, since the account does
        `abi.decode(userOp.signature, (bytes, bytes))` and requires **both** to verify. This is the
        first time ADR-005's array is load-bearing rather than displayed; a swapped bundle is
        rejected here, where the error can explain itself.
        ✅ `assertPqUserOpChain` — the ADR-026 (c) structural testnet gate, mirroring `mldsa.ts:52`.
        ⏳ **Still owed:** bundler RPC client (`eth_sendUserOperation`,
        `eth_estimateUserOperationGas`) and `eth_getUserOperationReceipt`.
        ⚠️ Receipt handling is not a rename: an EntryPoint tx can succeed while the inner call
        reverts (`UserOperationRevertReason`), so `receipt.status === 1` would be a silent
        "your send succeeded" lie.
  - [ ] 1.9.6.4 Smart-account model. 🔒 ADR-024's PQ-account ban lifts **here and only here**, when
        all four ADR-026 conditions hold. ⚠️ The account address must be **deployed before it is
        ever shown as a receive target** — a counterfactual CREATE2 address takes deposits at a
        contract that does not exist yet. ⚠️ `deriveDirection` breaks: on-chain `tx.from` is the
        **bundler's** EOA, so every send would render as an incoming transfer from a stranger.
  - [ ] 1.9.6.5 Claim + docs. Only once it ships and works: **"post-quantum transaction signing on
        BNB testnet, verified on-chain."** 🔒 Never implying mainnet funds are PQ-secured.
      - **DONE when:** a UserOp signed with ML-DSA-44 moves real testnet value, with a BscScan
        link, and a negative test proves the path refuses chainId 56.
      🔒 **Mainnet remains audit-gated and untouched.** ZKNOX ships unaudited ("DO NOT USE IN
      PRODUCTION"); this is a testnet capability only.
- [x] 1.9.5 **PQ Lab** — the shipped, user-reachable ML-DSA demonstration (ADR-022).
      ⚠️ **Ordering exception (PD-5):** built ahead of 1.9.2, which is blocked on two unresolved
      checks ([[memory]] §3: poqeth FIPS-205 wire compat, then gas). Recorded, not silent.
      Signs ONE worker-composed **EIP-191** message with BOTH 0x00 and 0x01 → a genuine length-2
      `SignatureBundle` (ADR-005's array, non-trivial for the first time). Both halves verified
      in-wallet. ML-DSA key derived from the BIP-39 master seed via `hkdf` + `accountLabel(0x01, i)`,
      so it survives restore-from-phrase.
      🔒 NOT an account: no transaction, no descriptor, no address, nothing persisted, and zero
      popup-supplied input. `deriveAccount()` stays ECDSA-hardcoded; the response schema has no
      address field, so a PQ deposit target is unrepresentable.
      🔒 Claim, pinned as a constant and asserted by exact match:
      **"ML-DSA-44 hybrid signing, verified in-wallet."**
- **DONE when:** 1.9.5 — a user opens PQ Lab on a store build, runs it, and sees a 2,420-byte
  ML-DSA-44 signature and a 65-byte ECDSA signature over the same digest, both marked verified
  in-wallet, with no PQ address anywhere. 1.9.2/1.9.3 — screen-recordable flow: create PQ-flagged
  account → send testnet tx → wallet shows the local ML-DSA signature verified in-wallet AND an
  on-chain SLH-DSA verification link on testnet BscScan.

---

## Step 1.10 — v0.2: mainnet default, seed entropy, PQ readiness

Governed by ADR-027/028/029 ([[architecture]] §12) and `plan-v0.2.md`. Context: v0.1.2 is LIVE on
the Chrome Web Store with real users, so every task here lands on a product people already hold
funds in.

🔒 **Founder-approved ordering change (2026-08-17).** The build order is NOT 1.10.1→1.10.5. Two
decisions reshaped it:

1. **1.10.4 (24-word seeds) is promoted ahead of the PQ work.** ML-DSA keys are HKDF-derived from
   the master seed (`keyring.ts:156`), so seed entropy is the ceiling for every future PQ key and is
   fixed forever at wallet creation. Shipping PQ accounts to users holding 12-word seeds would bake
   a 128-bit cap into the post-quantum path permanently. It is a one-way door, so it goes first.
2. **1.9.6 (ERC-4337 PQ transaction path) is prioritised ahead of the remaining 1.10 tasks.** The
   founder asked for new users to get ML-DSA with a quantum-resistant address; that capability is
   1.9.6, it exists only on BSC testnet, and it is already half-built. See the 🔒 note there.

🔒 **The original instruction also asked to REMOVE testnet. It was not removed, by founder decision
after review:** ML-DSA refuses every chain but 97 at four independent layers, `P4-FALLBACK` fails
the release gate without it, and [[SECURITY]] rows A6 and A9 both rest on it. Testnet is instead
HIDDEN — no normal user sees it (Settings › Advanced, default OFF). Same user-facing effect, none of
the loss.

- [x] **1.10.1 Mainnet default + Settings › Advanced testnet toggle.** ✅ DONE 2026-08-17.
      Fresh installs land on BSC mainnet (56); testnet behind `Show test networks` (default OFF).
      🔒 The default resolves by INSTALL AGE, not by a constant: `popup/settings/network.ts` reads
      `hasExistingVault(storage) ? FALLBACK_NETWORK (97) : DEFAULT_NETWORK (56)`. A naive flip of
      `DEFAULT_CHAIN_ID` would have been a FUND-LOSS bug — the old module failed CLOSED (every
      unreadable state → testnet); flipping only the constant inverts that into failing OPEN, so a
      practising user with a corrupt blob lands on mainnet and their next "practice" send spends
      real BNB. Existing v0.1.2 users are never silently moved.
      🔒 `shouldShowNetworkSelector = showTestNetworks || activeChainId === 97` — the `=== 97`
      clause is an anti-stranding trapdoor: turning the opt-in OFF while standing on testnet must
      not hide the only way back.
      Compliance `P4-TESTNET` was **rewritten, not deleted**, into `P4-FALLBACK` (asserts
      `FALLBACK_NETWORK = 97`) + `P4-FALLBACK-UNUSED` (asserts the fallback is actually REACHED).
      ⚠️ The second check is anchored on `await hasExistingVault(` and not on the bare identifier:
      a mutation test defeated the substring version — replacing every call with `false` left the
      import line intact, so the check passed on code that had lost the behaviour.
      Docs amended in the same commit: [[rules]] §1, `CLAUDE.md`, [[architecture]] §12 (ADR-027).
      **e2e:** `network.spec.ts` 7 → 8 tests. `:140` now opts into test networks first (confirming
      mainnet unmounts the selector in the same commit as the switch, so the assertion raced a
      disappearing element). The wallet-screen switch spec was INVERTED, not deleted — its subject
      was removed with `NetworkToggle`, so it now pins the absence; and its "leaving mainnet is
      instant, no confirm" leg was rehomed to a new Settings-driven spec rather than dropped.
      The "DEFAULT IS TESTNET" spec was renamed — it exercises the FALLBACK (its wallet exists), and
      the fresh-install→mainnet leg is a unit concern (`network.test.ts:28`).
- [x] **1.10.4 Seed entropy: 24-word default.** ✅ DONE 2026-08-18. `Keyring.generate` default
      128 → 256 — one token, because `createVault` already called it with no argument and
      `checkPhrase` already accepted 12 **or** 24. `protocol.ts` needed no change at all: `GENERATE`
      carries no strength field and the bounds were already written `.max(24)` / `index.max(23)` /
      `MNEMONIC words.min(12).max(24)`.
      🔒 **Creating a 12-word wallet is not offered** — no toggle, no advanced option (founder
      decision 2026-08-18). An irreversible entropy downgrade behind a friendly label is a trap,
      and it would have required a new `GENERATE` field nothing else needs. Import still takes 12
      and 24, so no existing wallet is locked out.
      ⚠️ **Quiz raised 3 → 6 words.** Holding it at 3 while the phrase doubled would have halved
      the check — 3-of-12 samples a quarter, 3-of-24 an eighth — and this is the one gate between a
      user and an unbacked-up wallet. ADR-029 names "the 3-word quiz", so an amendment is recorded
      under it in [[architecture]] §12, and [[rules]] §3 + `CLAUDE.md` §3 were re-synced.
      **Proved by test, not asserted:** 24-word KAT (`abandon ×23 art` →
      `0xF278cF59F82eDcf871d630F28EcC8056f25C1cdb`, BIP-39's canonical all-zero vector); an existing
      12-word wallet still restores to its reference address; and the `VaultEnvelope` format is
      byte-for-byte identical in shape between 12- and 24-word wallets, only `ct` being longer.
      The explicit `generate(128)` path is kept under test rather than deleted.
      ⚠️ Two latent bugs surfaced and were fixed: the per-word entrance stagger in `styles.css`
      stopped at `:nth-child(12)`, so words 13–24 would have popped in BEFORE words 1–12, inverting
      the one animation whose whole purpose is to slow the eye down; and `e2e/helpers.ts`'s
      `completeQuiz` filled `''` for a missing word, which left the submit button disabled and
      turned a caller's mistake into a Playwright TIMEOUT rather than a failure. It now fails loudly.
      `Onboarding.tsx` also hardcoded `wordCount={12}` on the done screen — now reported by whichever
      flow ran, so a 12-word *import* is described correctly too.
      🔒 `store-listing.md` said "a standard 12-word recovery phrase" — a **public** claim scanned by
      compliance Pass 3, corrected in the same commit.
- [x] **1.10.1b Guard the latent PQ address hazard.** ✅ DONE 2026-08-18.
      `signers/mldsa.ts` `getAddress()` returned the EIP-55 checksum of `keccak256(publicKey)` — a
      string indistinguishable from a fundable BSC address (`0x`, twenty bytes, correct checksum)
      for which **no spending key can exist**, because the EVM verifies secp256k1 and nothing else.
      Anything sent there is unrecoverable by anyone, permanently. It had ZERO call sites, which is
      exactly why it was cheap to fix now and would have been archaeology after 1.9.6 starts adding
      PQ call sites. It now rejects.
      🔒 It could not simply be deleted: `getAddress` is required by the `Signer` interface, which is
      uniform across schemes on purpose (ADR-005). Throwing is how a scheme says "I have no address"
      without breaking the seam — and a test asserts the seam still holds.
      ⚠️ The error message names where a PQ account address actually comes from — the **ERC-4337
      contract** (factory ‖ salt ‖ EntryPoint, ADR-026) — so a 1.9.6.4 implementer who hits it
      learns the answer instead of deleting the throw to make a call site compile.
      ⚠️ `mldsa.test.ts` pinned the old fingerprint behaviour; that test was REPLACED rather than
      extended, because the behaviour it guarded is the hazard being removed. Recorded here because
      [[rules]] §2 forbids rewriting a security test to make new code pass — this rewrite moves
      toward the guard, not around it. ADR-024's consequence paragraph updated from "never called"
      to "cannot be called".
- [ ] **1.10.3 PQ Lab → PQ Readiness.** Deferred until AFTER 1.9.6 lands, where it can point at a
      real PQ account instead of a demo. Fingerprint `PQ-FP: xxxx xxxx xxxx xxxx` (first 8 bytes of
      SHA-256(pubkey)) — 🔒 deliberately un-address-like: no `0x`, not 40 hex, no copy button,
      because the failure mode being designed against is a user pasting it somewhere as a
      destination. ⚠️ `PqLabScreen.tsx:103` renders a "BNB Smart Chain Testnet (97)" badge; with
      testnet hidden it advertises a network the UI says does not exist. Reword.
- [ ] **1.10.2 Fresh addresses + exposure indicator.** Exposed iff `nonce > 0` on ANY configured
      chain (one send anywhere reveals the pubkey everywhere) OR the local ledger shows it has
      signed. 🔒 Banned copy → Pass 3 grep: "quantum-safe address", "quantum-resistant address",
      "PQ address".
- [ ] **1.10.5 Docs, claims, compliance, release prep.**
      ⚠️ [[SECURITY]] row **A9 must be RE-ARGUED, not ticked**: it sets a gate ("1.7.5 + 1.3 Touch
      ID matrix + 1.5.3 real-send record should ALL be discharged before mainnet is offered to
      anyone but the founder") and ADR-027 walks straight through it.
      ⚠️ Stale wording to fix: `:458` below and A9 still say the 1.7.5 hour is "owed" — it was
      recorded for v0.1.2 (digest `43fef078…`).
      ⚠️ ADR-027's rationale cites 1.9.2 as the reason to keep testnet code; 1.9.2 was DROPPED by
      ADR-025. Restate the reason (QA + e2e + 1.9.6) so it does not rest on a dead dependency.
      🔒 `claims.md` does not exist — create it, or retarget copy authority to [[rules]] §3.
      🔒 A FRESH red-team hour bound to the v0.2.0 digest. `P6-REDTEAM` blocks the build otherwise;
      the v0.1.2 hour does not transfer.
- **DONE when:** a fresh profile lands on mainnet, an upgraded v0.1.2 profile keeps its network,
  testnet is invisible until Settings › Advanced is toggled, new wallets are 24 words, and
  `pnpm compliance` reaches a clean verdict.

---

## Step 1.11 — Home redesign, curated tokens, import by address

⚠️ **Appended retroactively 2026-08-18 (task 1.11.7).** 1.11.0–1.11.5 were built and committed
before this section existed, which meant the file `CLAUDE.md` names as the authority on what to
build next had no record of them — a later session reading it would have rebuilt work already done.
Recorded here with what was actually learned, not just what was asked for.

Governed by `docs/1.11/spec.md` (UI contract), `docs/1.11/core-notes.md` and `docs/1.11/ui-notes.md`
(handoffs). 🔒 Founder decisions: curated v1 is the pinned set only · artwork is identicons, no
remote images ever · no account switcher · tabs reuse the existing `goto-*` testids.

- [x] **1.11.0 Four scoped subagents.** ✅ `.claude/agents/` — ux-designer (writes the spec, no
      code), core-engineer (`packages/core` only), frontend-engineer (`apps/extension` only),
      security-reviewer (finds, does not implement; can BLOCK). Each definition carries the
      constraints that are easy to violate by accident: the byte-exact CSP, `web_accessible_resources`
      as a release-blocking forbidden key, the `--brand`/`--accent` separation, and the 380×540 popup.
      ⚠️ security-reviewer is told what its tooling **cannot** see — Pass 2 regexes `https?://` out of
      dist JS only, and MV3 CSP has no `img-src` — so reporting a green Pass 2 as proof of no image
      egress would be wrong.
- [x] **1.11.1 Token registry v2.** ✅ `TokenInfo` gains `logo`/`source`/`verifiedAt`/`pinned`;
      `pinnedTokens()`. BSC QNC/USDT/USDC, Ethereum USDT/USDC, Polygon USDT0/USDC/USDC.e. **BUSD
      dropped** (sunset — a dead stablecoin in the defaults invites routing real money through it).
      97 stays empty. New `pnpm tokens:verify` re-reads every entry from chain; it sits outside
      `pnpm test` deliberately, because a mocked RPC returns whatever the mock was told and only a
      real chain read catches a typo'd-but-valid address.
      ⚠️ Two findings that contradict what a reasonable person would assume: **USDT is 18 decimals on
      BSC but 6 on Ethereum and Polygon**, and **Tether's Polygon contract reports the symbol
      `USDT0`**. Polygon also carries **two** live contracts both reporting `USDC` (Circle-native and
      bridged USDC.e) — a real same-chain collision, and the reason nothing trust-bearing may key on
      symbol.
- [x] **1.11.2 Import hardening.** ✅ `RpcProvider.getCode` + `isContract`; `TokenImportError` with
      four typed reasons; bytes32-symbol fallback (MKR-era tokens were un-importable); per-call
      failure isolation replacing one `Promise.all`; `findSymbolCollision`; `removeToken`; shared
      `tx/bounds.ts`.
      🔒 A call to an address with NO contract SUCCEEDS at the EVM level and returns empty data, so
      without the code check a mistyped recipient decoded as a token with garbage metadata. 🔒 A
      failing `decimals()` now REFUSES rather than defaulting to 18 — there is no safe default.
- [x] **1.11.3 Multicall3 balances.** ✅ `tx/multicall.ts`, `aggregate3` with `allowFailure: true`,
      chunked at 50, falling back to per-token reads when the batch fails. Backoff added to the RPC
      rotation loop, which retried instantly — the wrong answer to a 429.
      🔒 **`success` alone does not mean the bytes are usable, verified against live BSC rather than
      assumed:** a reverting contract returns `success: false` with empty data, but an EOA or
      self-destructed contract returns **`success: true`** with empty data, because the EVM treats a
      call to a codeless address as a trivial success. Gating on `success` would hand `0x` to a
      decoder and take the whole batch down over an address that was never a token.
      ⚠️ Backoff then exposed **two pre-existing bugs**: `refreshBalances` persisted balances it had
      never read (a failed chain with no prior cache was written as `wei: '0'`, recording a zero as
      fact and able to clobber a real balance), and `BalancesPanel.load()` had no staleness guard, so
      on a slow network the previous chain's response could land after a switch and overwrite it.
- [x] **1.11.4 Home redesign.** ✅ `TokenMark`, `TabBar`, `TokenRow`; network pill; middle-truncated
      address with copy; hide-zero toggle; "Other networks" group.
      🔒 Artwork is **address-keyed, never symbol-keyed** — a symbol is attacker-controlled, so
      symbol-keyed artwork hands every fake "USDT" the real token's mark. Identicons fold all 20
      address bytes (four would let someone grind a vanity address whose mark matches a token you
      trust) and are documented as a **differentiator, not a security control**.
      ⚠️ `data-testid="address"` is read as TEXT and asserted equal to the full 42 characters by 7
      e2e cases, so the visible truncation is `address-short` and the full value stays under
      `address` as `.sr-only` — using clip, never `display:none`, because `helpers.ts` calls
      `.waitFor()` which defaults to `state:'visible'`.
      🔒 `visibleBalances()` is **not** used on this path: it filters `userAdded || raw > 0n`, which
      would drop exactly the pinned zero-balance rows that must always show.
- [x] **1.11.5 ImportTokenPanel.** ✅ One component mounted in **both** Home and Send; it previously
      lived only inside `SendFlow`, so Home could not add a token at all. Import is now two steps —
      look up, then confirm — so the user sees symbol, name and **decimals** before anything is
      added.
      🔒 One message per failure cause, with RPC failure a **fifth, separate** case: reporting an
      unreachable chain as "this is not a token" sends someone looking in entirely the wrong place.
      `findSymbolCollision` runs before the add is offered; on a hit the confirm becomes "Add anyway"
      at danger weight.
- [x] **1.11.6 e2e + the image-egress proof.** ✅ DONE 2026-08-18. `e2e/tokens.spec.ts`, 5 specs:
      import by address, the spoof warning naming BOTH contracts, the typed no-contract error, Send
      picking an imported token, and the image-request counter.
      🔒 The counter is the ONLY thing in this repo that can prove the no-remote-images claim.
      Compliance Pass 2 regexes `https?://` out of **dist JS only** — not HTML, CSS, PNG or JSON —
      and MV3 CSP accepts only `script-src`/`object-src`/`worker-src`, so it has no `img-src`. A
      remote `<img>` is caught by neither, and a green Pass 2 is not evidence.
      ⚠️ **The first version of this test was VACUOUS and passed anyway.** It aborted every request,
      so the token list was empty, `TokenMark` never mounted, and no artwork was ever rendered — it
      would have stayed green with remote images everywhere. Caught by deliberately injecting a
      remote `<img>` into `TokenMark` and watching the test NOT fail. It now stubs the chain so rows
      actually render, imports a token so a user-added mark is on screen, and **asserts marks are
      present before asserting the count** — a precondition, because a count over nothing is zero.
      Re-verified with the probe: it fails and names the URL. A test never seen to fail is not known
      to work.
      Bundle delta: none. No asset was added; identicons are inline SVG.
- [x] **1.11.7 Claims, docs, and this section.** ✅ `claims.md` created as the claims authority, with
      `pass3-claims.mjs` amended (it previously said "there is no claims.md — do not invent one", a
      🔒 note reversed in the open rather than routed around) and a **drift check** proving the doc
      and the enforcement agree in both directions. 1.6.2's false multicall claim corrected.
- **DONE when:** a user opens Home, sees their pinned tokens with marks, imports a token by address
  and is warned if it copies a curated symbol — and an e2e counter proves not one image request left
  the machine.

---
---

# PHASE 2 — WEB APPLICATION

Goal: the same wallet as a web app at app.qnovaa.com, reusing `packages/core` unchanged.
Crypto phase may be 0 or 1 depending on audit timing — the core decides, not the shell.

## Step 2.0 — Core portability audit
**Blocked by:** Phase 1 complete (or at 1.7+)

- [ ] 2.0.1 Verify `packages/core` has zero `chrome.*` references (storage/alarms behind adapters)
- [ ] 2.0.2 Extract any leaked extension-isms found; version core as `0.2.0`
- [ ] 2.0.3 Define web adapters: storage → IndexedDB (idb), scheduling → visibility-aware timers
- **DONE when:** core test suite passes in a plain browser environment (no extension APIs) via Vitest browser mode.

## Step 2.1 — Web app scaffold (`apps/web`)
**Blocked by:** 2.0

- [ ] 2.1.1 Vite + React + TS app; same tsconfig base; Tailwind shared preset with marketing site
- [ ] 2.1.2 Crypto worker: same worker code, bundled as module worker; 🔒 same isolation rules
- [ ] 2.1.3 Security headers (host-level): strict CSP incl. `wasm-unsafe-eval` only,
      COOP/COEP, HSTS, no third-party scripts on wallet routes
- [ ] 2.1.4 🔒 Web-specific threat note in [[SECURITY]]: XSS blast radius is bigger than in
      an extension popup — CSP + zero inline scripts + framework escaping mandatory;
      no analytics scripts on any route that can hold an unlocked vault
- **DONE when:** placeholder app deploys (static hosting + headers verified via securityheaders.com scan).

## Step 2.2 — Auth & vault on the web
**Blocked by:** 2.1

- [ ] 2.2.1 WebAuthn bound to the app.qnovaa.com RP ID; PRF-first, passphrase fallback (same A)
- [ ] 2.2.2 Vault storage in IndexedDB via adapter; same VaultEnvelope format —
      🔒 envelope format is now a cross-product compatibility contract; version it, never fork it
- [ ] 2.2.3 Session model: re-auth on tab focus loss beyond N minutes (web analog of B);
      lock on tab close via pagehide best-effort
- [ ] 2.2.4 Optional encrypted export/import (file-based, passphrase-wrapped) for moving
      between extension and web — 🔒 export is ciphertext envelope only, never plaintext mnemonic
- **DONE when:** create/unlock/lock e2e green in Playwright (chromium + webkit); envelope
  created in extension imports cleanly into web build.

## Step 2.3 — Feature parity port
**Blocked by:** 2.2

- [ ] 2.3.1 Send/receive/simulation/multi-chain dashboards ported (core logic untouched —
      this step is UI + adapters only; if core changes are needed, STOP and fix the abstraction instead)
- [ ] 2.3.2 Responsive layout (this app is the mobile-web stopgap until Phase 3)
- [ ] 2.3.3 Activity history with IndexedDB persistence
- **DONE when:** the Phase-1 e2e suite (rewritten against web selectors) passes fully on testnet.

## Step 2.4 — Web-only additions
**Blocked by:** 2.3

- [ ] 2.4.1 WalletConnect v2 (wallet side) — replaces the extension's deferred dApp story
      on web; session approval UI reuses the tx-preview/simulation components
      - [ ] 2.4.1.1 🔒 Every WC request routes through the SAME simulation + preview path;
            no silent signing; origin shown prominently
      - [ ] 2.4.1.2 Wire `popup/tx/TypedData.tsx` into the `eth_signTypedData_v4` path — the
            component was built in 1.5.5.4 and has been deliberately unreferenced ever since,
            waiting for exactly this. 🔒 If typed-data signing ships WITHOUT it, a user approves a
            structured payload they cannot read, which is the drainer's favourite surface.
- [ ] 2.4.2 Beta cohort expansion + Sentry web project (same scrubbing rules)
- **DONE when:** connect to a testnet dApp via WC, receive a tx request, simulation renders,
  sign, confirm on-chain; rejecting works; sessions listable & revocable.

---
---

# PHASE 3 — MOBILE APP

Goal: iOS + Android app, same core (TS), native key security. Crypto phase inherited from core.

## Step 3.0 — Platform architecture decisions
**Blocked by:** Phase 2 at 2.3+

- [ ] 3.0.1 Framework: React Native (Expo dev-client) — reuses TS core; document the
      alternative (native Swift/Kotlin) and why rejected (solo-founder velocity, one core)
- [ ] 3.0.2 🔒 Key custody model — THE mobile-specific decision:
  - [ ] 3.0.2.1 Vault key wrapped by a key held in Secure Enclave (iOS) / StrongBox-or-TEE
        Keystore (Android), unlock gated by BiometricPrompt/LocalAuthentication
  - [ ] 3.0.2.2 Seed/privkeys remain in the JS-side vault model (envelope format unchanged),
        decrypted transiently in a JSI worklet context — document explicitly that mobile JS
        has no Web Worker equivalent; the isolation boundary is the native wrap + transient decrypt
  - [ ] 3.0.2.3 🔒 Envelope compatibility: same VaultEnvelope; a backup restores across
        extension/web/mobile
- [ ] 3.0.3 Storage adapter: MMKV or SQLite (encrypted values only — same rule)
- **DONE when:** an ADR (architecture decision record) for 3.0.1–3.0.3 is written and committed.

## Step 3.1 — Scaffold & native security plumbing
**Blocked by:** 3.0

- [ ] 3.1.1 Monorepo integration: `apps/mobile` consumes `@qnovaa/core` (metro config for pnpm workspace)
- [ ] 3.1.2 Native keystore module: create/wrap/unwrap vault key; biometric gate;
      invalidate-on-biometric-change enabled
- [ ] 3.1.3 🔒 Screen security: FLAG_SECURE (Android) / screenshot obscuring (iOS) on all
      screens that can show the mnemonic; blur app switcher snapshot
- [ ] 3.1.4 Root/jailbreak detection → warning (not hard block), documented reasoning
- **DONE when:** create-wallet → biometric unlock → relaunch → unlock flow works on one
  physical iOS + one physical Android device; mnemonic screen provably absent from app-switcher snapshot.

## Step 3.2 — Feature port
**Blocked by:** 3.1

- [ ] 3.2.1 Onboarding + mandatory backup verification (same quiz rule — no receive until verified)
- [ ] 3.2.2 Send/receive/simulation/dashboard on testnet; QR SCANNING added (camera) for
      recipient addresses — validate scanned payload strictly (address or EIP-681 URI only)
- [ ] 3.2.3 Push/pending-tx notifications (local notifications from a foreground service /
      BGTask; no third-party push with addresses — 🔒 privacy)
- **DONE when:** full e2e testnet pass on both platforms; core untouched (same STOP rule as 2.3.1).

## Step 3.3 — Store release & beta
**Blocked by:** 3.2

- [ ] 3.3.1 TestFlight + Play Internal Testing tracks; store-compliance review (both stores
      have crypto-wallet policies — self-custody wording required, no exchange functionality claimed)
- [ ] 3.3.2 Sentry mobile (same scrubbing), crash-free-rate gate ≥99.5% before widening cohort
- [ ] 3.3.3 Unified release train doc: core version → extension/web/mobile shells, one
      envelope-format compatibility test in CI across all three
- **DONE when:** invited testers on both platforms can restore a wallet created in the
  Phase-1 extension from its encrypted backup and send a testnet transaction.

---
---

# ORTHOGONAL TRACK — CRYPTOGRAPHIC MIGRATION (do not confuse with product phases)

These advance `packages/core` and apply to ALL product shells at once. Each has its own
gate; none block the product phases above except where stated.

- **Crypto Phase 0 (now):** ECDSA-only. Ships with Product Phase 1. ✅ built above
- **Crypto Phase 1 (hybrid):** ECDSA + ML-DSA-44 both sign (ERC-4337 path). 🔒 GATE:
  third-party audit ($150K–400K) complete before ANY PQ signing touches mainnet funds.
  liboqs-wasm replaces @noble for production. SLH-DSA-128s backup authentication lands here too.
- **Crypto Phase 2 (PQ-preferred):** PQ default, classical for compatibility. Gate: Phase 1
  stable in production + gas economics acceptable (precompile progress: EIP-8051 watch).
- **Crypto Phase 3 (PQ-only):** classical retired. Gate: Q-Day pressure / regulator mandate.
- **Never, in any phase:** XMSS/LMS or any stateful signing. **FALCON-512 has no entry point.**
  Its only planned home was the native L1, and that is **dropped** (2026-07-31 — QNovaa is a
  wallet, not a chain). If FALCON is ever revisited it needs a new justification and FIPS 206
  final; until then it is not on any roadmap, public or internal.

---

# ORTHOGONAL TRACK — TOKEN & PROTOCOL (QNC utility)

> ⚠️ **Added 2026-07-31.** Guardian recovery, staking, governance and the burn mechanisms are
> promised on qnovaa.com, in the whitepaper and in the tokenomics page — and until now they existed
> in **no build plan at all**. That is why the public roadmap had nothing checkable to say about
> them, and why `TOKEN_UTILITY` had to be rewritten into future tense. Marketing ran ahead of the
> plan; this track is the plan catching up.
>
> 🔒 Nothing here is started. The QNC token and its vesting contract ARE deployed and verifiable;
> everything below is not. Do not let the public roadmap imply otherwise ([[site-rules]] §1).

**Blocked by:** Phase 1 shipped to the store. The wallet has to exist and be trusted before the
recovery network built on top of it means anything.

## Step T.1 — Guardian recovery, cryptography first
- [ ] T.1.1 Shamir Secret Sharing over the encrypted recovery payload in `packages/core` —
      k-of-n split/recombine with KAT vectors and a property test for "fewer than k learns nothing"
- [ ] T.1.2 🔒 Threat note in [[SECURITY]]: what a guardian sees, what a colluding quorum sees, and
      the honest statement that this reduces — never eliminates — self-custody loss risk
- [ ] T.1.3 Recovery UX in the extension: nominate guardians, show threshold, rehearse a recovery
- **DONE when:** a wallet is recovered end-to-end from k shares on testnet, with the storage audit
  proving no share is ever persisted in plaintext.

## Step T.2 — Guardian node + staking contract
- [ ] T.2.1 `QNCStaking.sol` — stake, unstake with cooldown, slashing entry point.
      🔒 Ask before writing it: this is the first Solidity in the project and needs an audit budget
- [ ] T.2.2 Guardian node service: holds a share, responds to threshold requests, proves liveness
- [ ] T.2.3 Slashing conditions defined and testable (prolonged unavailability, refusal, provable
      misbehaviour), with the challenger path
- **DONE when:** a guardian stakes on testnet, serves a recovery, and a misbehaving guardian is
  slashed by a challenger — all on-chain and reproducible.

## Step T.3 — Burn mechanics
- [ ] T.3.1 Wire `burnFromPremium` to a real caller (the staking contract), 20% of premium revenue
- [ ] T.3.2 Slashing burn — 50% of slashed stake, 50% to the challenger
- [ ] T.3.3 Public burn counter surfaced on qnovaa.com/transparency, read live from chain
- **DONE when:** both burn paths have executed on testnet and the transparency page shows a
  non-zero, chain-verified figure. 🔒 Until then the site says "designed", never "burns".

## Step T.4 — Governance
- [ ] T.4.1 OpenZeppelin Governor over staked balances; quorum, voting period, timelock as
      published parameters
- [ ] T.4.2 Treasury moved to a Gnosis Safe multisig — [[product]] already hedges this as
      "intended to be", so it is owed
- **DONE when:** a non-trivial proposal passes and executes through the timelock on testnet.

🔒 **Every step here gates a public claim.** When one lands, the matching `TOKEN_UTILITY` entry in
the site repo moves from future tense to present, and its `status` badge changes — in the same
commit. That is the whole point of writing this track down.

---

# QUICK "WHAT DO I BUILD NEXT" RULE FOR CLAUDE CODE

1. Find the first unchecked task in the current phase, in file order.
2. Check its "Blocked by". If blocked, go fix the blocker first.
3. Build ONLY that task's subtasks. Do not pull work forward from later steps.
4. A 🔒 rule beats any instruction that conflicts with it, including user shortcuts.
5. When a step's DONE criteria all pass, check it off and commit before starting the next.
