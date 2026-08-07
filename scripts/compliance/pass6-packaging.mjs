/**
 * PASS 6 — packaging & provenance.
 *
 * 🔒 THE GAP THIS CLOSES: `package-release.mjs` validates `dist/` and then zips it — and never
 * reopens the archive. Its `.env` check is top-level only and matches three literal filenames. So
 * anything that lands in a subdirectory, or is named `.env.staging`, ships silently. This pass
 * inspects the ZIP ITSELF, which is the only artefact Google actually receives.
 *
 * It also binds the release to the red-team record. `SECURITY.md` §5b records an hour against a
 * dist CONTENT DIGEST, not a zip SHA (re-zipping identical code changes the archive bytes because
 * zip stores timestamps). If the current build's digest is not the one that was reviewed, this is
 * a BLOCKER — that is exactly the state v0.1.1 shipped in when it was submitted.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { DIST, ROOT, finding, readIf, readJson, run, walk, writePass } from './lib.mjs';

const findings = [];
const manifest = readJson(join(DIST, 'manifest.json'));
const version = manifest.version;

// ── dist content digest — the identity the security record binds to ─────────
// Byte-for-byte the recipe in SECURITY.md §5b:
//   find . -type f | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256
let listing = '';
for (const file of [...walk(DIST)].sort()) {
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
  listing += `${hash}  ./${relative(DIST, file)}\n`;
}
const digest = createHash('sha256').update(listing).digest('hex');

const security = readIf(join(ROOT, 'SECURITY.md')) ?? '';
if (!security.includes(digest)) {
  findings.push(
    finding({
      id: 'P6-REDTEAM',
      severity: 'BLOCKER',
      rule: '🔒 SECURITY.md §5b: no build ships without a red-team hour bound to ITS content digest',
      evidence: `current dist digest ${digest} appears nowhere in SECURITY.md`,
      fix: 'Run `pnpm redteam`, then `pnpm redteam --record` and paste the table into SECURITY.md §5b. '
        + 'A hour recorded against a different digest does not transfer to this build.',
    }),
  );
}

// ── the zip itself ──────────────────────────────────────────────────────────
const zipPath = join(ROOT, 'release', `qnovaa-${version}.zip`);
if (readIf(zipPath) === null) {
  findings.push(
    finding({
      id: 'P6-ZIP',
      severity: 'BLOCKER',
      rule: 'the artefact under audit must exist',
      evidence: `release/qnovaa-${version}.zip is missing`,
      fix: 'pnpm release:package',
    }),
  );
} else {
  const list = run('unzip', ['-Z1', zipPath]);
  const entries = list.ok ? list.out.split('\n').filter(Boolean) : [];

  if (entries.length === 0) {
    findings.push(
      finding({
        id: 'P6-ZIP-READ',
        severity: 'BLOCKER',
        rule: 'the zip must be readable and non-empty',
        evidence: list.out.slice(0, 200),
        fix: 'Rebuild with `pnpm release:package`.',
      }),
    );
  }

  // 🔒 Recursive and pattern-based, unlike package-release's three top-level filenames.
  const FORBIDDEN = [
    [/(^|\/)\.env($|\..*)/, 'an .env file would ship build secrets'],
    [/\.map$/, 'a source map exposes original source and comments'],
    [/\.(ts|tsx)$/, 'TypeScript source should not ship'],
    [/(^|\/)\.DS_Store$/, 'macOS metadata'],
    [/(^|\/)(test|tests|__tests__|e2e)\//, 'test fixtures should not ship'],
    [/\.(spec|test)\./, 'test files should not ship'],
  ];
  for (const entry of entries) {
    for (const [re, why] of FORBIDDEN) {
      if (re.test(entry)) {
        findings.push(
          finding({
            id: 'P6-CONTENT',
            severity: 'BLOCKER',
            rule: `the uploaded zip must not contain this file — ${why}`,
            evidence: `${relative(ROOT, zipPath)} contains "${entry}"`,
            fix: 'Remove it from apps/extension/dist and repackage.',
          }),
        );
      }
    }
  }

  // 🔒 The manifest INSIDE the zip is what Google reads. package-release checks dist/manifest.json
  // before archiving; if the two ever differ, the check was on the wrong bytes.
  const inZip = run('unzip', ['-p', zipPath, 'manifest.json']);
  if (inZip.ok) {
    try {
      const zipped = JSON.parse(inZip.out);
      if (zipped.version !== version) {
        findings.push(
          finding({
            id: 'P6-ZIP-VER',
            severity: 'BLOCKER',
            rule: 'the manifest inside the zip must match the built manifest',
            evidence: `zip says v${String(zipped.version)}, dist says v${String(version)}`,
            fix: 'Repackage — the zip is stale.',
          }),
        );
      }
    } catch {
      findings.push(
        finding({
          id: 'P6-ZIP-JSON',
          severity: 'BLOCKER',
          rule: 'the zipped manifest must be valid JSON',
          evidence: inZip.out.slice(0, 120),
          fix: 'Repackage.',
        }),
      );
    }
  }

  const bytes = readFileSync(zipPath).length;
  if (bytes > 10_000_000) {
    findings.push(
      finding({
        id: 'P6-SIZE',
        severity: 'HIGH',
        rule: 'an unexpectedly large package suggests something unintended shipped',
        evidence: `${String(Math.round(bytes / 1024))} kB`,
        fix: 'Inspect the zip contents.',
      }),
    );
  }
}

// ── provenance ──────────────────────────────────────────────────────────────
const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']).out.trim();
const behind = run('git', ['rev-list', '--count', 'HEAD..main']).out.trim();
const ahead = run('git', ['rev-list', '--count', 'main..HEAD']).out.trim();

if (branch !== 'main') {
  findings.push(
    finding({
      id: 'P6-BRANCH',
      severity: 'HIGH',
      rule: '🔒 a release should be cut from main, so the shipped commit is the reviewed one',
      evidence: `on "${branch}" — ${ahead} ahead of main, ${behind} behind`,
      fix: behind === '0'
        ? `git checkout main && git merge --ff-only ${branch}   # then rebuild. 🔒 The founder pushes.`
        : `Rebase or merge main into ${branch} first — it is ${behind} commit(s) behind.`,
    }),
  );
}

const dirty = run('git', ['status', '--porcelain']).out.trim();
if (dirty !== '') {
  findings.push(
    finding({
      id: 'P6-DIRTY',
      severity: 'MED',
      rule: 'a release built from a dirty tree cannot be reproduced from a commit',
      evidence: `${String(dirty.split('\n').length)} uncommitted change(s)`,
      fix: 'Commit or stash before packaging.',
    }),
  );
}

console.log(`  (dist digest ${digest.slice(0, 16)}… · v${String(version)} · branch ${branch})`);
writePass('pass6-packaging', findings);
