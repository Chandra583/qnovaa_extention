/**
 * PASS 1 — manifest & permissions.
 *
 * 🔒 DELEGATES rather than duplicates. `scripts/package-release.mjs` already asserts
 * manifest_version 3, `permissions === ['storage']` (exact set equality, both directions), the
 * exact CSP string, and the absence of host_permissions / content_scripts /
 * web_accessible_resources / externally_connectable. Re-implementing those here would create two
 * sources of truth for one rule, and the copy that drifts is the one nobody reads.
 *
 * What this pass ADDS:
 *   - promotes package-release's listing WARNINGS (icons, description, name) to findings — they
 *     block the Web Store upload, so a warning that nobody reads is the wrong severity
 *   - cross-checks each requested permission against real usage in source
 *   - emits compliance/permissions-justification.md from that usage
 *   - single-purpose drift check on the manifest description
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIST, OUT_DIR, ROOT, finding, readIf, readJson, run, walk, writePass } from './lib.mjs';

const findings = [];
const manifestPath = join(DIST, 'manifest.json');
const manifest = readIf(manifestPath) === null ? null : readJson(manifestPath);

if (manifest === null) {
  writePass(
    'pass1-manifest',
    [
      finding({
        id: 'P1-000',
        severity: 'BLOCKER',
        rule: 'a built artifact must exist to audit',
        evidence: `${manifestPath} is missing`,
        fix: 'pnpm build',
      }),
    ],
  );
  process.exit(0);
}

// ── delegate the hard manifest assertions ───────────────────────────────────
const release = run('node', ['scripts/package-release.mjs']);
if (!release.ok) {
  // package-release exits 1 on a real violation and prints "✗ …" lines. Surface each one.
  for (const line of release.out.split('\n').filter((l) => l.trim().startsWith('✗'))) {
    findings.push(
      finding({
        id: 'P1-REL',
        severity: 'BLOCKER',
        rule: 'package-release manifest assertion (permissions / CSP / forbidden keys / stale dist)',
        evidence: line.trim(),
        fix: 'Fix the manifest or rebuild. These are rules.md §1 guardrails, not preferences.',
      }),
    );
  }
  if (findings.length === 0) {
    findings.push(
      finding({
        id: 'P1-REL-X',
        severity: 'BLOCKER',
        rule: 'package-release must succeed',
        evidence: release.out.trim().split('\n').slice(-4).join(' | '),
        fix: 'Run `pnpm release:package` directly and read the output.',
      }),
    );
  }
}

// ── listing gaps: package-release only WARNS; these block an upload ──────────
if (manifest.icons?.['128'] === undefined) {
  findings.push(
    finding({
      id: 'P1-ICON',
      severity: 'BLOCKER',
      rule: 'the Web Store rejects an upload without a 128×128 icon',
      evidence: `dist/manifest.json icons = ${JSON.stringify(manifest.icons ?? null)}`,
      fix: 'Add a 128 key to manifest.icons.',
    }),
  );
}

const description = typeof manifest.description === 'string' ? manifest.description : '';
if (description === '') {
  findings.push(
    finding({
      id: 'P1-DESC',
      severity: 'BLOCKER',
      rule: 'the store listing requires a description',
      evidence: 'dist/manifest.json has no description',
      fix: 'Add a description ≤132 chars.',
    }),
  );
} else if (description.length > 132) {
  findings.push(
    finding({
      id: 'P1-DESC-LEN',
      severity: 'BLOCKER',
      rule: 'store Summary is capped at 132 characters',
      evidence: `description is ${String(description.length)} chars`,
      fix: 'Shorten it, and keep store-listing.md §1 byte-identical.',
    }),
  );
}

// 🔒 store-listing.md §1 says the Summary must be byte-identical to the manifest description.
// That was a manual checkbox; a reviewer comparing the two is the cheapest red flag to avoid.
const listing = readIf(join(ROOT, 'store-listing.md')) ?? '';
if (description !== '' && !listing.includes(description)) {
  findings.push(
    finding({
      id: 'P1-SYNC',
      severity: 'HIGH',
      rule: 'manifest description must match the store-listing Summary byte-for-byte',
      evidence: `store-listing.md does not contain: "${description.slice(0, 60)}…"`,
      fix: 'Re-sync store-listing.md §1 with dist/manifest.json.',
    }),
  );
}

// 🔒 The version is declared TWICE — apps/extension/{package.json,manifest.json} — and nothing
// synced them. package-release.mjs compares dist/ against source manifest.json only, so bumping one
// and forgetting the other passes every existing check. manifest.json is what the store reads;
// package.json is what every human reads. A silent disagreement between them is how you upload a
// build believing it is a different version than it is.
const pkgVersion = String(readJson(join(ROOT, 'apps/extension/package.json')).version ?? '');
if (pkgVersion !== String(manifest.version ?? '')) {
  findings.push(
    finding({
      id: 'P1-VERSION',
      severity: 'HIGH',
      rule: 'apps/extension/package.json and manifest.json must declare the same version',
      evidence: `package.json = ${pkgVersion}, manifest.json = ${String(manifest.version)}`,
      fix: 'Set both to the same value. The store reads manifest.json; humans read package.json.',
    }),
  );
}

if (/\(dev\)|\bdev\b/i.test(String(manifest.name ?? ''))) {
  findings.push(
    finding({
      id: 'P1-NAME',
      severity: 'BLOCKER',
      rule: 'the shipped name must not carry a dev marker',
      evidence: `name = "${String(manifest.name)}"`,
      fix: 'Remove the dev marker from manifest.name.',
    }),
  );
}

// ── permission ↔ usage cross-check ──────────────────────────────────────────
// An unused permission is an automatic rejection: the store requires each one to be necessary.
const permissions = Array.isArray(manifest.permissions) ? manifest.permissions : [];
const USAGE = {
  storage: /chrome\s*\.\s*storage/,
};

const usageEvidence = [];
for (const perm of permissions) {
  const probe = USAGE[perm];
  if (probe === undefined) {
    findings.push(
      finding({
        id: `P1-PERM-${perm}`,
        severity: 'BLOCKER',
        rule: 'every permission needs a documented, verifiable use',
        evidence: `manifest requests "${perm}" and this pass has no usage probe for it`,
        fix: `Add a probe to USAGE in pass1, or remove "${perm}" from the manifest.`,
      }),
    );
    continue;
  }
  const hits = [];
  for (const file of walk(join(ROOT, 'apps/extension/src'))) {
    if (!/\.tsx?$/.test(file)) continue;
    const src = readIf(file) ?? '';
    src.split('\n').forEach((line, i) => {
      if (probe.test(line)) hits.push(`${file.replace(ROOT, '')}:${String(i + 1)}`);
    });
  }
  if (hits.length === 0) {
    findings.push(
      finding({
        id: `P1-UNUSED-${perm}`,
        severity: 'BLOCKER',
        rule: 'an unused permission is an over-broad request and will be rejected',
        evidence: `no call site matching ${String(probe)} for "${perm}"`,
        fix: `Remove "${perm}" from manifest.permissions.`,
      }),
    );
  } else {
    usageEvidence.push({ perm, hits });
  }
}

// ── single-purpose drift ────────────────────────────────────────────────────
// The store requires ONE narrow purpose. A description promising unrelated capability is drift.
const OFF_PURPOSE = [/\bswap\b/i, /\bbridge\b/i, /\bNFT\b/i, /\bDeFi\b/i, /\bexchange\b/i, /\bairdrop\b/i];
for (const re of OFF_PURPOSE) {
  if (re.test(description)) {
    findings.push(
      finding({
        id: 'P1-PURPOSE',
        severity: 'HIGH',
        rule: 'single purpose: the description must promise only a wallet',
        evidence: `description matches ${String(re)}`,
        fix: 'Remove the off-purpose capability from the description, or declare it honestly.',
      }),
    );
  }
}

writeFileSync(
  join(OUT_DIR, 'permissions-justification.md'),
  `# Permission justification — generated by \`pnpm compliance\`

Derived from actual call sites, not from prose. Regenerate rather than edit.

${usageEvidence
  .map(
    ({ perm, hits }) => `## \`${perm}\`

Used at ${String(hits.length)} site(s):

${hits.slice(0, 12).map((h) => `- \`${h}\``).join('\n')}${hits.length > 12 ? `\n- …and ${String(hits.length - 12)} more` : ''}
`,
  )
  .join('\n')}
🔒 The extension requests **no host permissions**, injects no content scripts, and exposes nothing
to visited pages — verified by \`package-release.mjs\`'s FORBIDDEN_KEYS check on every build.
`,
);

writePass('pass1-manifest', findings);
