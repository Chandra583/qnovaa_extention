/**
 * PASS 5 — project 🔒 guardrails (regression defence).
 *
 * Runs the suites that already encode the guardrails and folds their results in. Nothing here
 * re-implements an assertion: `boundary.spec.ts` proves the worker carries no network client,
 * `audit.spec.ts` proves no mnemonic is at rest, `webauthn.spec.ts` pins the exact storage keys and
 * an exhaustive persisted-field allowlist, `history.spec.ts` and `balances.spec.ts` prove the
 * privacy off-switches send zero requests.
 *
 * ⚠️ FLAKY-E2E HANDLING (founder decision, 2026-08-07). The suite fails ~1 spec per full run, a
 * different one each time, and each passes in isolation (memory.md §4). Treating every failure as a
 * BLOCKER would make the compliance verdict read BLOCKED about half the time for reasons unrelated
 * to compliance — which trains you to ignore it, and an ignored gate is worse than none. So a
 * failing spec is RE-RUN ONCE ALONE: passes → FLAKE (recorded, not blocking); fails twice → BLOCKER.
 */
import { finding, run, writePass } from './lib.mjs';

const findings = [];

// ── unit tests + gate ───────────────────────────────────────────────────────
for (const [id, cmd, args, rule] of [
  ['P5-TEST', 'pnpm', ['test'], 'unit suites encode the crypto and protocol guarantees'],
  ['P5-GATE', 'pnpm', ['gate'], 'security-gate (incl. its self-test) + knip dead-code'],
]) {
  const res = run(cmd, args);
  if (!res.ok) {
    findings.push(
      finding({
        id,
        severity: 'BLOCKER',
        rule,
        evidence: res.out.trim().split('\n').slice(-6).join(' | ').slice(0, 400),
        fix: `Run \`${cmd} ${args.join(' ')}\` and fix the failure. A guardrail regression is not a release blocker to be waived.`,
      }),
    );
  }
}

// ── e2e, with the flake protocol ────────────────────────────────────────────
const e2e = run('npx', ['playwright', 'test'], { cwd: `${process.cwd()}/apps/extension`, timeout: 900_000 });

if (!e2e.ok) {
  // Playwright prints "  1 failed\n    e2e/<file>.spec.ts:NN:N › <title>"
  const failed = [...e2e.out.matchAll(/^\s+(e2e\/[\w.-]+\.spec\.ts):\d+:\d+/gm)].map((m) => m[1]);
  const files = [...new Set(failed)];

  if (files.length === 0) {
    findings.push(
      finding({
        id: 'P5-E2E',
        severity: 'BLOCKER',
        rule: 'the e2e suite must pass',
        evidence: e2e.out.trim().split('\n').slice(-6).join(' | ').slice(0, 400),
        fix: 'Run `pnpm e2e` and read the output.',
      }),
    );
  }

  for (const file of files) {
    // 🔒 The re-run is the whole point: it distinguishes a known flake from a real regression.
    const retry = run('npx', ['playwright', 'test', file], {
      cwd: `${process.cwd()}/apps/extension`,
      timeout: 900_000,
    });
    findings.push(
      finding({
        id: retry.ok ? `P5-FLAKE-${file}` : `P5-E2E-${file}`,
        severity: retry.ok ? 'LOW' : 'BLOCKER',
        rule: retry.ok
          ? 'known flake: failed in a full run, passed in isolation (memory.md §4) — not a compliance defect'
          : '🔒 a guardrail spec failed TWICE — this is a real regression, not the flake',
        evidence: retry.ok
          ? `${file} failed in the full run, passed alone on re-run`
          : `${file} failed twice: ${retry.out.trim().split('\n').slice(-4).join(' | ').slice(0, 300)}`,
        fix: retry.ok
          ? 'No action for compliance. The underlying flake is tracked in memory.md §4 and still deserves a fix.'
          : `Fix ${file}. Do not resubmit with a failing guardrail spec.`,
      }),
    );
  }
}

writePass('pass5-guardrails', findings);
