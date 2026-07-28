/**
 * package-release (phases.md 1.8.4) — verifies the built extension, then zips it for upload.
 *
 * 🔒 THIS IS THE LAST GATE BEFORE CODE LEAVES FOR GOOGLE'S SERVERS, and it is the only one that
 * inspects the SHIPPED ARTEFACT rather than the source. CI proves the repo is sound; this proves
 * that what is about to be uploaded is the thing CI checked. The two are not the same claim — a
 * stale `dist/`, a hand-edited build output, or a `.env` swept in by a misconfigured copy all pass
 * every source-level check in the project and fail here.
 *
 * The permission/CSP assertions restate rules.md §1 against the built manifest. They are not
 * redundant with the hand audit (ADR-003): the audit covers the file in git, this covers the bytes
 * in the zip. A build plugin that injected `<all_urls>` would sail past the former.
 *
 * Zero dependencies, like the other scripts here. `zip` comes from the OS (present on macOS and on
 * GitHub's ubuntu runners); we fail with instructions rather than pulling an archiver into the tree.
 *
 * Usage: node scripts/package-release.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'apps/extension/dist');
const OUT_DIR = join(ROOT, 'release');
const SRC_MANIFEST = join(ROOT, 'apps/extension/manifest.json');
const DIST_MANIFEST = join(DIST, 'manifest.json');

/** 🔒 The audited surface (rules.md §1). Any drift here is a release-blocking failure. */
const ALLOWED_PERMISSIONS = ['storage'];
const REQUIRED_CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'";
/** Keys that would widen the extension's reach past what the MVP was audited for. */
const FORBIDDEN_KEYS = ['host_permissions', 'content_scripts', 'web_accessible_resources', 'externally_connectable'];

const problems = [];

function check(condition, message) {
  if (!condition) {
    problems.push(message);
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

if (!existsSync(DIST_MANIFEST)) {
  console.error('✗ package-release: apps/extension/dist is missing or unbuilt.\n  Run `pnpm build` first.');
  process.exit(1);
}

const source = readJson(SRC_MANIFEST);
const shipped = readJson(DIST_MANIFEST);
const version = shipped.version;

/* ── 1. the built artefact matches the audited source ─────────────────────── */

check(
  shipped.version === source.version,
  `dist/ is STALE: built v${shipped.version}, source says v${source.version}. Re-run \`pnpm build\`.`,
);
check(shipped.manifest_version === 3, `manifest_version is ${String(shipped.manifest_version)}, expected 3.`);

/* ── 2. 🔒 the shipped surface is the audited surface (rules.md §1) ────────── */

const permissions = shipped.permissions ?? [];
check(
  permissions.length === ALLOWED_PERMISSIONS.length && permissions.every((p) => ALLOWED_PERMISSIONS.includes(p)),
  `permissions drifted: shipped [${permissions.join(', ')}], audited [${ALLOWED_PERMISSIONS.join(', ')}]. ` +
    'A new permission requires a phases.md change FIRST (rules.md §1).',
);
check(
  shipped.content_security_policy?.extension_pages === REQUIRED_CSP,
  `CSP drifted from the audited policy.\n    shipped:  ${String(shipped.content_security_policy?.extension_pages)}\n    required: ${REQUIRED_CSP}`,
);
for (const key of FORBIDDEN_KEYS) {
  check(!(key in shipped), `manifest declares "${key}" — outside the audited MVP surface (rules.md §1).`);
}

/* ── 3. 🔒 nothing secret rode along ──────────────────────────────────────── */

for (const stray of ['.env', '.env.local', '.env.production']) {
  check(!existsSync(join(DIST, stray)), `${stray} is inside dist/ and would be UPLOADED. Remove it.`);
}

/* ── 4. store-listing readiness (advisory until the assets land) ──────────── */

const warnings = [];
if (!shipped.icons) {
  warnings.push('no "icons" — the Web Store REJECTS an upload without a 128x128 icon.');
}
if (!shipped.description) {
  warnings.push('no "description" — required for the store listing.');
}
if (typeof shipped.name === 'string' && /\(dev\)|\bdev\b/i.test(shipped.name)) {
  warnings.push(`name is "${shipped.name}" — still carries a dev marker.`);
}

/* ── report ───────────────────────────────────────────────────────────────── */

if (problems.length > 0) {
  console.error('✗ package-release: the artefact is NOT shippable.\n');
  for (const p of problems) {
    console.error(`  ✗ ${p}`);
  }
  process.exit(1);
}

console.log(`✓ package-release: dist/ verified against the audited manifest (v${version})`);

/* ── zip ──────────────────────────────────────────────────────────────────── */

mkdirSync(OUT_DIR, { recursive: true });
const zipPath = join(OUT_DIR, `qnovaa-${version}.zip`);
rmSync(zipPath, { force: true }); // idempotent: re-running a release must not append to a stale zip

try {
  // -r recurse, -q quiet, -X strip extra file attributes so the archive is reproducible.
  execFileSync('zip', ['-rqX', zipPath, '.'], { cwd: DIST });
} catch {
  console.error(
    '✗ package-release: `zip` is not available on this machine.\n' +
      '  macOS/Linux ship it; on Windows use WSL or `Compress-Archive` over apps/extension/dist.',
  );
  process.exit(1);
}

const kb = (statSync(zipPath).size / 1024).toFixed(1);
console.log(`✓ artefact: release/qnovaa-${version}.zip (${kb} kB)`);

if (warnings.length > 0) {
  console.log('\n⚠ store-listing gaps (task 1.8.1 — will block the UPLOAD, not this build):');
  for (const w of warnings) {
    console.log(`  ⚠ ${w}`);
  }
}

console.log('\nNext:');
console.log(`  git tag -a v${version} -m "v${version}" && git push origin v${version}`);
console.log('  Upload the zip at https://chrome.google.com/webstore/devconsole — see RELEASE.md');
