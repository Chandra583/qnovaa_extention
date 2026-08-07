/**
 * Shared helpers for the Chrome Web Store compliance suite (phases.md 1.8.1).
 *
 * WHY THE SUITE EXISTS: QNovaa Wallet was rejected on 2026-08-07 for a privacy-policy failure that
 * THREE separate documents told us to verify — and which our checks passed, because they asserted
 * "returns 200" and the site's SPA catch-all returns 200 for every path. A check that cannot fail
 * is not a check. This suite makes compliance executable instead of a prose checklist a human works
 * through, because the step a human skips is the one that never fails.
 *
 * 🔒 AUDIT ONLY. Nothing here modifies product code, the manifest, or the vault protocol.
 *
 * Zero dependencies, same as security-gate.mjs / package-release.mjs / redteam.mjs — a compliance
 * tool that needs its own install step breaks exactly when you need it.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const DIST = join(ROOT, 'apps/extension/dist');
export const OUT_DIR = join(ROOT, 'compliance');

/** BLOCKER = will cause rejection. Ordered most severe first; the runner sorts on this. */
export const SEVERITY = ['BLOCKER', 'HIGH', 'MED', 'LOW', 'INFO'];

/**
 * One finding. `evidence` must be a file:line or literal command output — never a paraphrase,
 * because the point of the report is that a reader can re-check it without trusting us.
 */
export function finding({ id, severity, rule, evidence, fix }) {
  if (!SEVERITY.includes(severity)) throw new Error(`bad severity "${severity}" in ${id}`);
  return { id, severity, rule, evidence, fix };
}

/** Writes compliance/<pass>.json and echoes a one-line summary. */
export function writePass(pass, findings) {
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, `${pass}.json`), `${JSON.stringify(findings, null, 2)}\n`);
  const blockers = findings.filter((f) => f.severity === 'BLOCKER').length;
  const worst = SEVERITY.find((s) => findings.some((f) => f.severity === s)) ?? 'clean';
  console.log(`  ${pass}: ${String(findings.length)} finding(s), worst ${worst}${blockers > 0 ? ` · ${String(blockers)} BLOCKER` : ''}`);
  return findings;
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function readIf(path) {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

/**
 * Runs a command, returning {ok, out} instead of throwing. Compliance passes must record a failure
 * as a finding, not die — a crashed pass produces no report, which reads as "nothing wrong".
 */
export function run(cmd, args, opts = {}) {
  try {
    const out = execFileSync(cmd, args, {
      cwd: opts.cwd ?? ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: opts.timeout ?? 600_000,
    });
    return { ok: true, out };
  } catch (err) {
    const e = /** @type {{stdout?: string, stderr?: string, message?: string}} */ (err);
    return { ok: false, out: `${e.stdout ?? ''}${e.stderr ?? ''}` || (e.message ?? 'failed') };
  }
}

/** Every file under a directory, recursively, minus noise. */
export function* walk(dir, skip = new Set(['node_modules', '.git', 'coverage'])) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return; // a missing directory is a finding for the caller, not a crash here
  }
  for (const name of entries) {
    if (skip.has(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full, skip);
    else yield full;
  }
}

/** Reports a line number for a match, so evidence is always file:line. */
export function lineOf(haystack, needle) {
  const idx = haystack.indexOf(needle);
  if (idx === -1) return null;
  return haystack.slice(0, idx).split('\n').length;
}
