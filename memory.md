# QNovaa — Working Memory (memory.md)

> Session-to-session state tracker. AI sessions read this at start and update §1 + §5
> in the same commit as completed work (rules.md workflow). Keep entries terse and factual.
>
> NOTE: this file was created during task 1.0 — the step-1.0 prompt referenced it but it
> did not yet exist. Structure below is minimal; extend as needed (append-only in §5).

## 0. ▶ START HERE (next session handoff)

**Project:** QNovaa — post-quantum-ready, self-custody crypto wallet (MV3 extension). Product = QNovaa, token = QNC.
**Repo:** this dir is the git root (pnpm workspace: `packages/core` + `apps/extension`).

**Done & committed:** 1.0 scaffold (`4890194`) · 1.1 typed vault protocol + worker lifecycle (`75f7c63`) · 1.2 crypto core: keyring, AES-256-GCM envelope, EcdsaSigner (`fc33e02`) · 1.3 WebAuthn passkey auth, hybrid PRF (this commit).

**⚠️ 1.3 CODE-COMPLETE, ONE THING OUTSTANDING:** the automated matrix is green (CDP virtual
authenticator, both `hasPrf: true` and `false`), but `phases.md` 1.3 DONE also requires the
**MANUAL matrix on real hardware** — a virtual authenticator cannot prove the Touch ID UX.
**The founder must run it** (see Manual below) before 1.3 is truly done. Boxes are ticked for the
implemented sub-tasks; do not treat the manual run as skippable.

**▶ NEXT: Step 1.4 — Wallet create/import UX + mandatory backup verification.** See `phases.md`
§1.4. Note 1.4.4 (reset/wipe) must clear BOTH `qnovaa.vault.envelope.v1` AND
`qnovaa.auth.credential.v1`. Note also: a passkey cannot be deleted programmatically — a wipe
strands the credential on the authenticator; the create flow reuses existing metadata rather than
re-registering (see `popup/auth/webauthn.ts`).

**How to work (rules.md workflow):** read `CLAUDE.md` (auto-loaded) + `rules.md` (🔒 canonical) + `phases.md` before coding. One phases.md task per commit, message tagged `[1.4.x]`; when DONE, check the box in `phases.md` AND update this file (§1 + §5) in the SAME commit. Ask before adding any dependency.

**Run/verify (from repo root):**
- `pnpm install` (only if node_modules missing) · `pnpm build` · `pnpm typecheck` · `pnpm lint` (zero-warnings) · `pnpm test` (66 passing) · `pnpm e2e` (Playwright, 4 specs incl. the PRF matrix)
- Manual (⚠️ the outstanding 1.3 DONE criterion): load `apps/extension/dist` at `chrome://extensions`.
  (a) PRF-capable: passphrase → Create → Touch ID (register, then PRF eval) → address appears.
  (b) Close + reopen popup → MUST read `vault: locked` → "Unlock with passkey" → same address.
  (c) Cancel the Touch ID prompt → clear error + passphrase fallback unlocks.
  (d) Service-worker console: `chrome.storage.local.get(console.log)` → envelope has BOTH wraps,
      no secret material.
- 🔒 Crypto is worker-only behind `@qnovaa/core/crypto` (ESLint-enforced). Popup imports `@qnovaa/core` only.
  Exception (1.3): `popup/auth/webauthn.ts` calls `crypto.subtle.importKey` ONCE, to turn raw PRF
  bytes into an unexportable handle. That is the lesser evil and is documented in ADR-009.

## 1. Current state

- **Current step:** 1.4
- **Last completed:** 1.3 (code-complete; ⚠️ manual Touch ID matrix still owed by the founder)
- **Date:** 2026-07-14

## 2. Key decisions in effect (beyond rules.md §3)

- Monorepo lives at `qnovaa/` (own git repo); governing docs copied to repo root.
- TypeScript pinned 5.9.3 (typescript-eslint 8.x requires <6.1.0 — TS 7 not yet supported).
- Vault protocol validated with **Zod 4.4.3** (architecture §3.3; user-approved dep in core).
- Vault logic split: pure protocol/session/dispatch/zeroize in `core/vault/` (unit-tested);
  transport (worker entry + popup `VaultClient`) in the extension shell.
- Worker typed via dedicated `apps/extension/tsconfig.worker.json` (WebWorker lib); `src/worker`
  excluded from the main tsconfig. Resolved the 1.0 `WorkerScope` cast debt.
- 1.1 `session.markActive` is a lifecycle STAND-IN for unlock — task 1.3 gates it behind passkey auth.
- Crypto deps: **ethers 6.17.0** (BIP-39/32/44 + secp256k1, ADR-004), **hash-wasm 4.12.0** (Argon2id).
- Envelope design (reconciles §4.1 circularity): vault secret is RANDOM (getRandomValues), KEK-wrapped;
  content key = HKDF(vaultSecret, "qnovaa/v1/vault-key"). Serializable (base64) — JSON/storage/postMessage-safe.
- **Zero crypto on main thread** enforced: crypto runtime lives behind subpath export `@qnovaa/core/crypto`
  (worker-only); ESLint bans it in popup/background. Popup gets envelope/adapter TYPES only (erased).
- Worker has no `chrome.*`: worker returns the ciphertext envelope; popup persists it via ChromeStorageAdapter.
- Core tsconfig lib includes `WebWorker` (for WebCrypto types); worker globals (self/postMessage/…) banned in core via ESLint.
- WebCrypto `BufferSource` needs `bufferSource()` narrowing helper (TS 5.7+ typed-array generic split).

## 3. Open questions

- `.claude/skills/grill-me/SKILL.md` referenced by step-1.0 prompt does not exist yet.

## 4. Known issues

- (none)

## 5. Session log (append-only, newest last)

<!-- format: ### YYYY-MM-DD — task id · one-line summary · outcome -->

### 2026-07-14 — 1.0 · monorepo + MV3 scaffold · DONE (all criteria pass)
- pnpm 11.13.0 workspace: `packages/core` (interface-only seams) + `apps/extension` (MV3, CRXJS).
- Locked seams shipped REAL: Signer/SignatureBundle (array, ADR-005), 4-byte descriptor types +
  SchemeByte enum (ADR-006), KDF label registry, chain registry w/ sign allowlist, adapters.
- Verified: build ✓ typecheck ✓ lint (0 warnings) ✓ vitest 2/2 ✓ playwright e2e 1/1 ✓;
  dist manifest diff = CRXJS service-worker loader rewrite ONLY (permissions/CSP identical).
- Deviations: memory.md created (didn't exist); grill-me skill absent — skipped, not invented;
  TypeScript pinned 5.9.3 (typescript-eslint <6.1.0 cap); worker `self` cast until task 1.1.1.

### 2026-07-14 — 1.1 · typed vault protocol + worker lifecycle · DONE (all criteria pass)
- `core/vault/`: protocol.ts (Zod discriminated unions INIT/PING/STATUS/LOCK ⇄ READY/PONG/STATUS/
  LOCKED/ERROR + AUTO_LOCKED event; parsers throw typed `VaultProtocolError`), session.ts (pure
  state machine, injected `now`, idle auto-lock, zeroize-on-lock), dispatch.ts (pure handler),
  zeroize.ts. 🔒 responses structurally secret-free (only future byte fields: sig/addr/pubkey).
- Extension: `popup/vault/client.ts` (`VaultClient` — spawns module worker, id-correlated w/
  crypto.randomUUID, per-req timeout, validates every inbound frame); `worker/crypto.worker.ts`
  rewritten (validate→dispatch→post, idle timer, malformed frame → ERROR not crash); popup demo
  (round-trip + Lock button); e2e asserts "worker round-trip OK" in the loaded extension.
- Verified: build ✓ (module worker bundles: `crypto.worker-*.js`) typecheck ✓ (main + worker
  tsconfig) lint 0 ✓ vitest 25/25 ✓ e2e 1/1 ✓; manifest permissions/CSP unchanged.
- Scoping: background SW left minimal (contract documented) — runtime message channel is 1.5/1.6.
- Manual auto-lock test: open `popup.html?idleLockMs=2000`, idle 2s → AUTO_LOCKED, vault shows locked.

### 2026-07-14 — 1.3 · WebAuthn passkey auth (hybrid PRF) · CODE-COMPLETE (manual matrix outstanding)
- Core: `wraps[]` → discriminated union (`pass` | `prf{credentialId,prfSalt,iv,wrappedKey}`), envelope
  stays **v:1** (architecture §3.1 always specified both kinds). ONE random vaultSecret, wrapped twice.
  `hkdf()` now takes `Uint8Array | CryptoKey`. `sealVault` THROWS without a passphrase → a PRF-only
  vault is impossible by construction. New `VaultErrorCode.AUTH_FAILED` (wrong pass / wrong PRF key /
  tampered envelope are deliberately indistinguishable — no oracle).
- 🔒 **ADR-009 — the PRF handoff.** WebAuthn is DOM-only, so PRF output MUST appear in the popup.
  It is imported to a **non-extractable HKDF CryptoKey** (WebCrypto FORBIDS extractable HKDF keys)
  and the raw buffer is zeroized; `z.instanceof(CryptoKey)` makes the schema REJECT raw bytes in
  that slot. Honest limit, recorded: PRF protects **at-rest**, NOT against a compromised popup.
- 🔒 **ADR-010 — AAD now binds the WRAP SET.** Caught in adversarial review: without it, an attacker
  with storage write access strips the prf wrap → silent downgrade to a *typed* (keyloggable)
  passphrase. Now strip/swap fails the outer GCM tag. Losing an authenticator still opens by
  passphrase (the wrap set is intact) — recovery is preserved.
- 🔒 **The 1.1 stand-in is DEAD:** `INIT` no longer calls `session.markActive`. Only a successful
  GENERATE/UNLOCK activates the session. Popup now opens **locked**.
- Extension: `popup/auth/webauthn.ts` is the ONLY file touching `navigator.credentials`. `rp.id` is
  **omitted** (Chrome defaults to the extension origin; naming a domain would need host permissions
  we're banned from adding). Credential metadata is persisted the INSTANT `create()` resolves —
  a passkey can't be deleted, so a cancelled 2nd tap must not strand orphans on retry.
- ADR-011: the no-PRF "passkey gate" (1.3.3.1) is UX only — the worker never verifies the assertion.
- Verified: build ✓ typecheck ✓ lint 0 ✓ **66 unit tests** (PRF round-trip, open-with-either,
  wrong-PRF-key fails, strip/credentialId/prfSalt tamper all rejected, INIT-leaves-locked, response
  secret-strip) ✓ **4 e2e** — CDP virtual authenticator drives BOTH matrix branches (`hasPrf`
  true → passkey-only unlock; false → passphrase fallback) + a storage secret-scan ✓.
- Manifest/CSP unchanged. No new dependencies.
- ⚠️ OUTSTANDING: the real-hardware Touch ID matrix (phases.md 1.3 DONE) — a virtual authenticator
  cannot prove the OS UX. Not skippable.

### 2026-07-14 — 1.2 · crypto vault core (keyring, envelope, ecdsa) · DONE (all criteria pass)
- Core crypto (worker-only): crypto/{random,aes,bytes}, kdf/{hkdf,argon2}, vault/{envelope,manager},
  descriptor codec bodies, EcdsaSigner (ethers) + registry, Keyring (generate/import/derive m/44'/60'/0'/0/i).
- Dev demo (user-opted): protocol GENERATE/UNLOCK ⇄ GENERATED/UNLOCKED (envelope = ciphertext, address/descriptor
  public); worker holds keyring while unlocked (guards double-unlock); ChromeStorageAdapter persists envelope;
  popup passphrase + Create/Unlock/Lock shows the derived address. Passphrase in transient component state only.
- Verified: build ✓ (worker bundles wasm) typecheck ✓ lint 0 ✓ **44 unit tests** (KAT: test-mnemonic → Hardhat
  addresses 0xf39F…2266 / 0x7099…79C8; envelope round-trip + bit-flip + AAD-tamper + wrong-pass fail; argon2
  deterministic; descriptor round-trip; sign→ethers-recover) ✓ e2e create-wallet ✓; manifest unchanged.
- Boundary proven: popup bundle has NO WebAssembly/SigningKey/Mnemonic markers; ESLint errors on popup crypto import.
- Manual: load dist, enter passphrase → Create (address + envelope in chrome.storage), Lock, reload, Unlock → same address.
