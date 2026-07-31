/**
 * version-bump (phases.md 1.8.4) — moves the whole repo to one new version, atomically.
 *
 * 🔒 manifest.json IS THE SOURCE OF TRUTH (ADR-003). The current version is read from there, never
 * from a package.json, and every other file is dragged to match it. This matters beyond tidiness:
 * task 1.8.3's `appVersion()` reads `chrome.runtime.getManifest().version`, so the manifest is
 * literally what a beta tester quotes in a bug report. If package.json and the manifest can drift,
 * the number in the report stops identifying the build.
 *
 * 🔒 CHROME VERSIONS ARE NOT SEMVER. The manifest accepts 1-4 dot-separated integers, each
 * 0-65535 — `0.1.0-beta.1` is REJECTED at upload with an unhelpful error. This script refuses to
 * write a prerelease rather than letting you discover that in the Web Store dashboard.
 *
 * Zero dependencies and no config, same as security-gate.mjs — a release tool that needs its own
 * install step is a release tool that breaks when you need it most.
 *
 * Usage:
 *   node scripts/version-bump.mjs patch|minor|major
 *   node scripts/version-bump.mjs 0.1.0
 *   node scripts/version-bump.mjs minor --allow-dirty
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MANIFEST = join(ROOT, 'apps/extension/manifest.json');

/** Every file carrying the version. The manifest leads; the rest follow. */
const PACKAGE_FILES = ['package.json', 'apps/extension/package.json', 'packages/core/package.json'];

const CHANGELOG = join(ROOT, 'CHANGELOG.md');

function fail(message) {
  console.error(`✗ version-bump: ${message}`);
  process.exit(1);
}

/** 🔒 Chrome's rule, not npm's: 1-4 dot-separated integers, each 0-65535, no prerelease suffix. */
function assertChromeCompatible(version) {
  const parts = version.split('.');
  if (parts.length < 1 || parts.length > 4) {
    fail(`"${version}" has ${parts.length} parts; Chrome allows 1-4.`);
  }
  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      fail(
        `"${version}" is not a valid Chrome extension version — "${part}" is not a plain integer.\n` +
          '  Chrome rejects prerelease/build suffixes (0.1.0-beta.1, 1.0.0+sha). Use 0.1.0.1 instead.',
      );
    }
    if (Number(part) > 65535) {
      fail(`"${version}" — "${part}" exceeds Chrome's per-part maximum of 65535.`);
    }
  }
}

/** Reads the JSON file, preserving nothing but its parsed value. */
function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

/**
 * Rewrites just the `"version"` line, textually.
 *
 * Deliberately NOT `JSON.stringify(readJson(...))`: that reformats the whole file — key order
 * survives, but comments-as-keys, trailing style, and indentation choices do not. The manifest is
 * hand-audited (ADR-003), and a release tool that reformats it makes every future audit diff
 * unreadable. One line changes; everything else is byte-identical.
 */
function writeVersion(path, next) {
  const source = readFileSync(path, 'utf8');
  const replaced = source.replace(/("version"\s*:\s*")[^"]*(")/, `$1${next}$2`);
  if (replaced === source) {
    fail(`could not find a "version" field to rewrite in ${path}`);
  }
  writeFileSync(path, replaced);
}

function nextVersion(current, bump) {
  if (/^\d/.test(bump)) {
    return bump; // an explicit target, e.g. `0.1.0`
  }
  const [major = 0, minor = 0, patch = 0] = current.split('.').map(Number);
  switch (bump) {
    case 'major':
      return `${major + 1}.0.0`;
    case 'minor':
      return `${major}.${minor + 1}.0`;
    case 'patch':
      return `${major}.${minor}.${patch + 1}`;
    default:
      return fail(`unknown bump "${bump}" — expected major, minor, patch, or an explicit version.`);
  }
}

/**
 * Promotes the `## [Unreleased]` block to a dated release heading and opens a fresh Unreleased.
 * Absent a CHANGELOG this is skipped with a warning rather than failing — the version bump is
 * still correct, and a missing changelog is a process gap, not a broken release.
 */
function updateChangelog(next) {
  let source;
  try {
    source = readFileSync(CHANGELOG, 'utf8');
  } catch {
    console.warn('  ! no CHANGELOG.md — skipping (create one, then re-run to start tracking)');
    return;
  }
  // 🔒 Anchor to a line-start HEADING, not the first substring. This file *documents* its own
  // conventions, so the literal "## [Unreleased]" also appears inside prose — an unanchored
  // replace rewrites the sentence explaining the format and leaves the real section unpromoted.
  const heading = /^## \[Unreleased\][ \t]*$/m;
  if (!heading.test(source)) {
    console.warn('  ! CHANGELOG.md has no "## [Unreleased]" heading — left untouched');
    return;
  }
  const today = new Date().toISOString().slice(0, 10);
  writeFileSync(
    CHANGELOG,
    source.replace(heading, `## [Unreleased]\n\n## [${next}] — ${today}`),
  );
}

/** A dirty tree means the artifact would not match the tag. Escapable, never silent. */
function assertCleanTree(allowDirty) {
  let status;
  try {
    status = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
  } catch {
    return; // not a git checkout (tarball, vendored copy) — nothing to verify
  }
  if (status.trim() !== '' && !allowDirty) {
    fail(
      'the working tree has uncommitted changes.\n' +
        '  A release tag must point at exactly what was built and tested.\n' +
        '  Commit first, or pass --allow-dirty if you know why you are doing this.',
    );
  }
}

const args = process.argv.slice(2);
const bump = args.find((a) => !a.startsWith('--'));
if (!bump) {
  fail('usage: node scripts/version-bump.mjs <major|minor|patch|x.y.z> [--allow-dirty]');
}

assertCleanTree(args.includes('--allow-dirty'));

const current = readJson(MANIFEST).version;
const next = nextVersion(current, bump);
assertChromeCompatible(next);

if (next === current) {
  fail(`already at ${current} — nothing to do.`);
}

writeVersion(MANIFEST, next);
for (const file of PACKAGE_FILES) {
  writeVersion(join(ROOT, file), next);
}
updateChangelog(next);

console.log(`✓ version-bump: ${current} → ${next}`);
console.log(`  manifest.json (source of truth) + ${String(PACKAGE_FILES.length)} package.json files`);
console.log('\nNext:');
console.log(`  1. Review the diff and edit CHANGELOG.md's [${next}] section`);
console.log(`  2. git commit -am "release: v${next}"`);
console.log(`  3. pnpm release:package    # builds + verifies + zips the upload artifact`);
console.log(`  4. git tag -a v${next} -m "v${next}" && git push origin v${next}`);
