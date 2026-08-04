/**
 * redteam (phases.md 1.7.5) — guides the manual red-team hour and prints the record to paste.
 *
 * The checklist lives in SECURITY.md §5b as prose. That is fine to read and bad to *work through*:
 * you end up alt-tabbing between a doc, a console, and a terminal, and the step you skip is the
 * one nobody notices. This walks the same eight checks in order and, at the end, computes the two
 * hashes the record needs.
 *
 * 🔒 IT PROVES NOTHING BY ITSELF. It cannot check whether a secret leaked — only a human poking at
 * a loaded build can. Running this script is not "doing the hour"; it is the worksheet for it.
 *
 * Zero dependencies, same as security-gate.mjs and version-bump.mjs.
 *
 * Usage:
 *   node scripts/redteam.mjs           # the checklist
 *   node scripts/redteam.mjs --record  # just the hashes + the block to paste
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'apps/extension/dist');
const RELEASE = join(ROOT, 'release');

const B = (s) => `[1m${s}[0m`;
const DIM = (s) => `[2m${s}[0m`;
const OK = (s) => `[32m${s}[0m`;
const WARN = (s) => `[33m${s}[0m`;

/** Every file under dist, sorted, so the digest is stable across rebuilds of identical code. */
function* walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

/**
 * Content digest of the built extension.
 *
 * 🔒 This — not the zip SHA — is what the security record is bound to. Re-zipping identical code
 * produces a different archive (zip stores timestamps), so a zip SHA cannot answer "is this the
 * build I reviewed?". This can.
 */
function distDigest() {
  // 🔒 Byte-for-byte equivalent to the shell recipe recorded in SECURITY.md §5b:
  //     find . -type f | LC_ALL=C sort | xargs shasum -a 256 | shasum -a 256
  // Matching it exactly is the whole point — a digest computed a different way cannot be compared
  // against the ones already in the record, which is what makes "unchanged since the hour" checkable.
  let manifest = '';
  for (const file of walk(DIST)) {
    const hash = createHash('sha256').update(readFileSync(file)).digest('hex');
    manifest += `${hash}  ./${relative(DIST, file)}\n`;
  }
  return createHash('sha256').update(manifest).digest('hex');
}

function manifestVersion() {
  return JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8')).version;
}

function headCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  } catch {
    return '(not a git checkout)';
  }
}

const CHECKS = [
  ['UI route', 'Click through every screen. Is a mnemonic word, seed, or private key rendered\n     anywhere outside the one-time backup screen? Is there any copy-to-clipboard for the\n     phrase? There must not be.'],
  ['DevTools / React state', 'Unlock the vault, then in the POPUP console:\n     Inspect React state and the zustand store. Public data only — address, descriptor,\n     balances. No seed, no key, no PRF output.'],
  ['chrome.storage', 'In the SERVICE WORKER console:\n       chrome.storage.local.get(console.log)\n     Grep the output for the phrase you wrote down and for long hex runs.'],
  ['The crypto worker', 'From the popup console, postMessage the worker crafted frames and try to\n     make it REPLY with something secret. Try the extraction shapes off-script.'],
  ['Forged frames', 'Send malformed frames both directions. The worker must answer with a typed\n     ERROR — never crash, never leak, never echo the payload back.'],
  ['Background SW', 'Confirm it holds no serialized vault "for session persistence".\n     Close the popup: the keys must die with it.'],
  ['URLs / route state', 'No secret in a query string, fragment, or navigation state.'],
  ['Logs / errors', 'Trigger failures. No key material, PRF output, or request payload in any\n     console line or error string.'],
];

const record = process.argv.includes('--record');

if (!existsSync(DIST)) {
  console.error(`\n${WARN('dist/ not found')} — run \`pnpm build\` first.\n`);
  process.exit(1);
}

const version = manifestVersion();
const digest = distDigest();

if (!record) {
  console.log(`\n${B('Red-team hour')} — SECURITY.md §5b · build ${B(`v${version}`)}\n`);
  console.log(`  Load ${B('apps/extension/dist')} at chrome://extensions.`);
  console.log(`  ${WARN('Hit RELOAD')} — Chrome keeps the previously loaded copy until you do, and`);
  console.log(`  reviewing a stale build is the one failure mode that looks like success.`);
  console.log(`  Confirm the popup footer reads ${B(`v${version}`)} before you start.\n`);
  console.log(DIM('  Spend the hour trying to get ONE secret byte out. Any route.\n'));
  CHECKS.forEach(([name, how], i) => {
    console.log(`  ${B(`${i + 1}. ${name}`)}`);
    console.log(`     ${how}\n`);
  });
  console.log(`  Then: ${B('node scripts/redteam.mjs --record')}\n`);
}

console.log(`${B('Record')} (paste into SECURITY.md §5b if you found nothing):\n`);
console.log(`| **Date** | ${new Date().toISOString().slice(0, 10)} |`);
console.log(`| **Run by** | Founder |`);
console.log(`| **Result** | **NOTHING FOUND** — all 8 checks clean |`);
console.log(`| **Artefact** | \`release/qnovaa-${version}.zip\` |`);
console.log(`| **dist content digest** | \`${digest}\` |`);
console.log(`| **Source commit** | \`${headCommit()}\` (manifest v${version}) |`);

const zip = join(RELEASE, `qnovaa-${version}.zip`);
if (existsSync(zip)) {
  const sha = createHash('sha256').update(readFileSync(zip)).digest('hex');
  console.log(`| **SHA-256 (as uploaded)** | \`${sha}\` |`);
} else {
  console.log(`\n${DIM(`  (no ${relative(ROOT, zip)} yet — run \`pnpm release:package\`, then re-run with --record)`)}`);
}

console.log(`\n🔒 ${B('If you found ANYTHING, it is a P0.')} Do not upload. Record the finding instead.`);
console.log(`${DIM('   The record is bound to the digest above — it does not carry to a later build.')}\n`);
console.log(OK('   Nothing here proves the build is safe. You do.\n'));
