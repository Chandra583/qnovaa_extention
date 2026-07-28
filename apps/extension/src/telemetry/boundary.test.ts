/**
 * 🔒 The telemetry boundary (phases.md 1.8.2) — the negative test for the rule `report.ts` claims.
 *
 * The comment in `report.ts` says "the crypto worker has no reporting path". A comment cannot stop
 * anyone; this can. The worker holds the mnemonic, seed, KEK, and private keys, so its uncaught
 * errors are the ones most likely to embed them (rules.md §0.1) — wiring a reporter into it would
 * look like an improvement in review and would be a fund-loss-grade leak.
 *
 * Static source assertion in the spirit of `e2e/boundary.spec.ts`: read the shipped source, prove
 * the import is absent. If someone adds it, this fails loudly with the reason.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Every `.ts`/`.tsx` file under `dir`, recursively. */
function sourcesIn(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      return sourcesIn(full);
    }
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('🔒 telemetry boundary', () => {
  it('the crypto worker NEVER imports the reporter — its errors can carry key material', () => {
    for (const file of sourcesIn(join(SRC, 'worker'))) {
      const source = readFileSync(file, 'utf8');
      expect(source, `${file} imports telemetry — the worker must never report (rules.md §0.1)`).not.toMatch(
        /from ['"].*telemetry/,
      );
    }
  });

  it('the background service worker never reports either — it is not a UI surface', () => {
    for (const file of sourcesIn(join(SRC, 'background'))) {
      const source = readFileSync(file, 'utf8');
      expect(source, `${file} imports telemetry`).not.toMatch(/from ['"].*telemetry/);
    }
  });

  it('exactly ONE call site installs the reporter — the popup entry', () => {
    // Not a style preference: a second install would double-report, and more importantly it would
    // mean someone wired reporting into a surface nobody audited for what it holds.
    const callers = sourcesIn(SRC)
      .filter((f) => !f.includes('/telemetry/'))
      .filter((f) => /installErrorReporter\s*\(/.test(readFileSync(f, 'utf8')));

    expect(callers.map((f) => f.slice(SRC.length + 1))).toEqual(['popup/main.tsx']);
  });
});
