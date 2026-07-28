# Releasing QNovaa Wallet

The runbook for phases.md **1.8.4**. Covers cutting a build, uploading it, and widening the beta
cohort 20 → 100 → 500.

## Cut a release

```bash
pnpm install --frozen-lockfile
pnpm build && pnpm typecheck && pnpm lint && pnpm test && pnpm gate && pnpm e2e   # everything green first
pnpm version:bump minor          # or patch / major / an explicit 0.1.0
#   → edit CHANGELOG.md's new section, then:
git commit -am "release: v0.1.0"
pnpm build                       # rebuild so dist/ carries the NEW version
pnpm release:package             # verifies the artefact, writes release/qnovaa-0.1.0.zip
git tag -a v0.1.0 -m "v0.1.0" && git push origin v0.1.0
```

`release:package` refuses to produce a zip if the built manifest has drifted from the audited one —
permissions beyond `storage`, a relaxed CSP, `host_permissions`, `content_scripts`, or a stray
`.env` inside `dist/`. That check runs against the **bytes being uploaded**, not the source, which
is the only place a build-time injection would show up.

It also warns (without blocking) about store-listing gaps: missing `icons`, missing `description`,
and a name still carrying `(dev)`. Those block the Web Store upload, not the build.

## Upload

1. [Chrome Web Store dev console](https://chrome.google.com/webstore/devconsole) → your item →
   **Package** → upload `release/qnovaa-<version>.zip`.
2. Fill the listing (task 1.8.1): icons, screenshots (≥1 at 1280×800), description, **privacy
   policy URL on qnovaa.com**, and the per-permission justification for `storage`.
3. Submit. Review typically takes hours to a few days; a wallet may draw extra scrutiny.

## Staged rollout — 20 → 100 → 500

> **Read this before picking a visibility.** phases.md 1.8.1 says *unlisted*, but **unlisted does
> not enforce cohort size** — anyone with the link can install, and links get forwarded. If the
> 20 → 100 → 500 staging is meant to *limit blast radius* rather than merely pace invitations, you
> need **Private** visibility with a trusted-tester list (a Google Group), which Google enforces at
> install time. Unlisted + link discipline is a convention; private + group is a control.
> For a pre-beta wallet that can move real money on mainnet, prefer the control.

| Stage | Cohort | Promote when |
|---|---|---|
| 1 | 20 | 72h with no P0/P1, crash-free sessions ≥ 99.5% (Sentry), no unresolved fund-safety report |
| 2 | 100 | 1 week at stage 1 clean, plus ≥5 testers who completed a real send on testnet |
| 3 | 500 | 2 weeks at stage 2 clean, and mainnet opt-in exercised by ≥10 testers without incident |

Crash-free rate comes from Sentry (task 1.8.2, `VITE_SENTRY_DSN` must be set in the release build —
it is **not** set by default, so verify a test error arrives before trusting an empty dashboard).

**Rolling back:** the Web Store has no "unpublish this version" — you publish a *newer* version.
Keep the previous zip in `release/` so you can bump the patch number and re-upload the known-good
build immediately. This is why the artefacts are versioned and kept.

## Before the first public release

Owed by the founder, not by code:

- **1.7.5** manual red-team hour — SECURITY.md §5b checklist, record the SHA and result
- **1.8.1** store listing: assets, privacy policy page, permissions justification
- Set `VITE_SENTRY_DSN` and `VITE_FEEDBACK_URL` in the release build environment
- Confirm the Step 1.8 DONE-when: a thrown test error reaches Sentry with no PII
