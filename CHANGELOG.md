# Changelog

All notable changes to QNovaa Wallet. Format follows [Keep a Changelog](https://keepachangelog.com/1.1.0/).

Versions here are **Chrome extension versions** — 1-4 dot-separated integers, no prerelease
suffixes. `0.1.0-beta.1` is not a thing the Web Store will accept; use `0.1.0.1`.
`scripts/version-bump.mjs` enforces this so you find out here rather than at upload.

> **Maintaining this file:** add entries under `## [Unreleased]` as you go.
> `pnpm version:bump` promotes that block to a dated release heading and opens a fresh one.

## [Unreleased]

### Changed

- **New wallets start on BNB Smart Chain, not testnet.** v0.1.2 opened on testnet, so people funded
  what they believed was their wallet, saw `0.0`, and had no way to tell they were on a network
  whose coins are worthless by design. Testnet still exists — it moved to Settings › Advanced.
  🔒 If you already have a wallet, nothing moves: your network is untouched, and an unreadable
  preference still resolves to testnet rather than toward real money.
- **New recovery phrases are 24 words instead of 12.** The phrase is the entropy ceiling for every
  key this wallet will ever derive, and it is fixed at creation — it cannot be raised later, by an
  update or by you. Existing 12-word wallets keep working and are not migrated; import accepts both.
  The backup check now asks for six words rather than three, so it still covers a quarter of the
  phrase.

### Added

- **A real token list on the home screen.** Curated tokens for BNB Smart Chain, Ethereum and
  Polygon, each shown with a mark, name and balance, with zero-balance rows tucked behind a toggle.
  🔒 Every curated address was read back from its own chain before shipping — symbol and decimals
  included, because decimals decide where the decimal point lands on a transfer.
- **Import a token by contract address, from the home screen.** Previously this was buried inside
  Send. It now reads the contract first and shows you its symbol, name and decimals **before**
  anything is added, and it warns you — plainly — when a contract copies the symbol of one QNovaa
  already knows. Scam tokens are made exactly that way. You can also remove a token you added.
- **Token marks that cannot lie.** Artwork is generated from the contract address, so two contracts
  claiming the same ticker look different. 🔒 Nothing is fetched from the internet to draw them: a
  logo request would tell someone else which tokens you hold.

### Fixed

- Balances no longer flicker back to the previous network's numbers when you switch chains on a slow
  connection.
- A chain QNovaa could not reach is no longer recorded as holding zero — "we could not read this"
  and "this is empty" are different things, and one of them was overwriting the other.


## [0.1.1] — 2026-08-04

Onboarding now explains where your keys come from. No cryptographic change.

### Added

- **Derivation rail** (1.8.6): the create-wallet screens now show the real chain — entropy →
  words (BIP-39) → one 64-byte seed → **ECDSA secp256k1** for your address **and**
  **ML-DSA-44** for PQ Lab. This answers the question the old screen invited: *"twelve words — is
  that the post-quantum part?"* It is not, and the true answer is the better story: one seed
  already covers both eras.
  🔒 The bit pattern shown is **decorative and generated locally** — never the real entropy, never
  the seed. Key material does not enter the DOM of the backup screen.
- **The scheme on the final screen**: the address now carries the algorithm that derived it,
  decoded from the account descriptor rather than hardcoded — so it stays true if that ever
  changes.
- **"Open my wallet"** ends onboarding by opening the popup and dismissing the setup tab, instead
  of leaving a finished page behind. If the popup cannot be opened, the tab is deliberately left
  in place with its pin instructions rather than stranding you with neither.

### Changed

- Nothing about signing, storage, permissions, or the vault format. Permissions remain `storage`
  only; the wire protocol is untouched.

## [0.1.0] — 2026-07-31

First Chrome Web Store release.

### Added

- **Settings → About** (1.8.3): the running build's version, read from the shipped manifest so it
  cannot drift from what the store served, plus an optional feedback link for beta testers
  (`VITE_FEEDBACK_URL`). No link renders when unconfigured — a dead support link is worse than a
  visibly absent one.
- **Crash reporting** (1.8.2): errors only, no SDK, no session replay. Addresses, tx hashes, and
  bare 32+ character hex runs are stripped before send. The crypto worker has no reporting path at
  all, enforced by a static test. Off entirely unless `VITE_SENTRY_DSN` is set.
- **Release pipeline** (1.8.4): `pnpm version:bump` moves the repo to one version with the manifest
  as source of truth; `pnpm release:package` verifies the built artefact against the audited
  permission/CSP surface and produces the upload zip.
- **Brand assets** (1.8.1): the real hexagon-Q mark replaces a placeholder nova star, with a
  reproducible generator (`pnpm brand:assets`, verified byte-identical by `pnpm brand:check`) and
  the 16/32/48/128 icon set the Web Store requires.
- **PQ Lab** (1.9.5, ADR-022): a real NIST ML-DSA-44 (FIPS-204) signature you can produce and watch
  the wallet verify, offline, on your own device — alongside an ECDSA signature over the same
  digest. It is a **demonstration, not an account**: it signs a message, has no address, holds no
  funds, and moves nothing. Your balances are secured by ECDSA. Testnet only.

### Fixed

- **Activity tab no longer shows a false API-key error** (1.5.10). With no history proxy configured,
  the wallet claimed keyless mode anyway, which suppressed the empty-key guard and sent a keyless
  request to Etherscan — surfacing "Etherscan rejected that API key" for a key the user never
  entered. It now fails closed with an accurate prompt and sends no request at all.
- **`pnpm version:bump` no longer corrupts CHANGELOG.md.** It replaced the first *substring* match
  of `## [Unreleased]`, which lands in this file's own prose describing the convention, rewriting
  that sentence and leaving the real section unpromoted. Now anchored to a line-start heading.

### Security

- Feedback and Sentry destinations are both https-only; any other scheme is rejected at runtime and
  the feature silently disables rather than rendering an attacker-controllable `href` or shipping
  crash reports in the clear.
- The provider now refuses `keyless` without a proxy `baseUrl` at construction, so no object exists
  that could send a keyless request straight to Etherscan.
