# QNovaa — Working Memory (memory.md)

> Session-to-session state tracker. AI sessions read this at start and update §1 + §5
> in the same commit as completed work (rules.md workflow). Keep entries terse and factual.
>
> NOTE: this file was created during task 1.0 — the step-1.0 prompt referenced it but it
> did not yet exist. Structure below is minimal; extend as needed (append-only in §5).

## 1. Current state

- **Current step:** 1.1
- **Last completed:** 1.0
- **Date:** 2026-07-14

## 2. Key decisions in effect (beyond rules.md §3)

- Monorepo lives at `qnovaa/` (own git repo); governing docs copied to repo root.
- TypeScript pinned 5.9.3 (typescript-eslint 8.x requires <6.1.0 — TS 7 not yet supported).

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
