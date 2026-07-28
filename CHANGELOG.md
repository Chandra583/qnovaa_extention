# Changelog

All notable changes to QNovaa Wallet. Format follows [Keep a Changelog](https://keepachangelog.com/1.1.0/).

Versions here are **Chrome extension versions** — 1-4 dot-separated integers, no prerelease
suffixes. `0.1.0-beta.1` is not a thing the Web Store will accept; use `0.1.0.1`.
`scripts/version-bump.mjs` enforces this so you find out here rather than at upload.

> **Maintaining this file:** add entries under `## [Unreleased]` as you go.
> `pnpm version:bump` promotes that block to a dated release heading and opens a fresh one.

## [Unreleased]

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

### Security

- Feedback and Sentry destinations are both https-only; any other scheme is rejected at runtime and
  the feature silently disables rather than rendering an attacker-controllable `href` or shipping
  crash reports in the clear.

---

<!--
No released versions yet. The first will be v0.1.0 — the closed-beta build described by
phases.md Step 1.8, gated on the 1.7.5 red-team hour and the 1.8.1 store listing.
-->
