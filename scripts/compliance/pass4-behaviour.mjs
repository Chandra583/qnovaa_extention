/**
 * PASS 4 — deceptive behaviour & remote code.
 *
 * `security-gate.mjs` now enforces eval / new Function / remote import in SOURCE. This pass asserts
 * the same properties on the BUILT BUNDLE, which is what Google actually receives — source can be
 * clean while a dependency ships `new Function` into the artefact.
 *
 * 🔒 THE TRAP: `wasm-unsafe-eval` legitimately contains the substring "unsafe-eval", and it is in
 * our CSP on purpose (hash-wasm's Argon2id). RELEASE.md:99 documents the quote-anchored grep that
 * gets this right. A bare /unsafe-eval/ here would fail every single run and get the pass ignored.
 */
import { join } from 'node:path';
import { DIST, ROOT, finding, readIf, readJson, walk, writePass } from './lib.mjs';

const findings = [];

// ── remote code in the shipped artefact ─────────────────────────────────────
// Minified vendor code legitimately contains the *word* eval in error strings, so match calls.
const BUNDLE_RULES = [
  { re: /(^|[^.\w$])eval\s*\(/, label: 'eval(' },
  { re: /\bnew\s+Function\s*\(/, label: 'new Function(' },
  { re: /\bimport\s*\(\s*[`'"]https?:\/\//, label: "import('https://…')" },
];

for (const file of walk(DIST)) {
  if (!/\.(js|html)$/.test(file)) continue;
  const code = readIf(file) ?? '';
  const rel = `dist/${file.split('/dist/')[1] ?? file}`;
  for (const { re, label } of BUNDLE_RULES) {
    const m = re.exec(code);
    if (m === null) continue;
    const line = code.slice(0, m.index).split('\n').length;
    findings.push(
      finding({
        id: `P4-REMOTE-${label.replace(/\W/g, '')}`,
        severity: 'BLOCKER',
        rule: '🔒 rules.md §1 + Web Store remote-code policy: the Privacy tab answers "No" to remote code',
        evidence: `${rel}:${String(line)} contains ${label} — "${code.slice(Math.max(0, m.index - 30), m.index + 50).replace(/\s+/g, ' ')}"`,
        fix: 'Remove it, or — if a dependency introduced it — replace the dependency. The store answer '
          + 'is a flat No and must stay true of the uploaded bytes.',
      }),
    );
  }
}

// ── CSP cross-check on the SHIPPED manifest ─────────────────────────────────
const manifest = readJson(join(DIST, 'manifest.json'));
const csp = manifest.content_security_policy?.extension_pages ?? '';

// 🔒 Quote-anchored, per RELEASE.md:99. `'wasm-unsafe-eval'` must NOT match; a bare `'unsafe-eval'`
// (or `'unsafe-inline'`) must.
for (const bad of ["'unsafe-inline'", "'unsafe-eval'"]) {
  const withoutWasm = csp.replace(/'wasm-unsafe-eval'/g, '');
  if (withoutWasm.includes(bad)) {
    findings.push(
      finding({
        id: 'P4-CSP',
        severity: 'BLOCKER',
        rule: '🔒 rules.md §1: the CSP may never be relaxed with unsafe-inline or bare unsafe-eval',
        evidence: `dist/manifest.json CSP contains ${bad}: "${csp}"`,
        fix: "Restore: script-src 'self' 'wasm-unsafe-eval'; object-src 'none'",
      }),
    );
  }
}

// A remote script origin in the CSP would permit exactly what "No remote code" denies.
const remoteOrigin = /script-src[^;]*\bhttps?:\/\//.exec(csp);
if (remoteOrigin !== null) {
  findings.push(
    finding({
      id: 'P4-CSP-ORIGIN',
      severity: 'BLOCKER',
      rule: 'script-src must be self-only — a remote origin contradicts the remote-code answer',
      evidence: `CSP: "${csp}"`,
      fix: "Remove the remote origin from script-src.",
    }),
  );
}

// ── a .wasm emitted separately would be fetched at runtime ──────────────────
// RELEASE.md's remote-code justification states the WASM is INLINED. Verify that claim.
const wasmFiles = [...walk(DIST)].filter((f) => f.endsWith('.wasm'));
if (wasmFiles.length > 0) {
  findings.push(
    finding({
      id: 'P4-WASM',
      severity: 'BLOCKER',
      rule: 'the remote-code justification states the WASM is inlined, not fetched',
      evidence: wasmFiles.map((f) => `dist/${f.split('/dist/')[1]}`).join(', '),
      fix: 'Re-inline the WASM, or correct the Privacy-tab answer in RELEASE.md — it currently '
        + 'claims "no .wasm file is even emitted separately".',
    }),
  );
}

// ── testnet default honestly represented ────────────────────────────────────
// 🔒 rules.md §1: testnet is the default, mainnet is an explicit opt-in. If the UI ever implies
// otherwise, the listing's safety story stops being true.
const registry = readIf(join(ROOT, 'packages/core/src/chains/registry.ts')) ?? '';

// ⚠️ REWRITTEN 2026-08-17 for ADR-027, NOT deleted. This check used to assert
// `DEFAULT_CHAIN_ID === 97`. ADR-027 moved fresh installs to mainnet, so that assertion is now
// false by design — but deleting the check would silently drop the part of the rule that still
// protects funds. What the amended rules.md §1 forbids is resolving an UNREADABLE preference
// toward mainnet, so that is what is asserted here.
const network = readIf(join(ROOT, 'apps/extension/src/popup/settings/network.ts')) ?? '';

// 🔒 The fallback for an existing wallet must be testnet. A naive flip of the constant would make
// the module fail OPEN — a corrupted preference would land a practising user on mainnet and their
// next "practice" send would spend real BNB.
if (!/FALLBACK_NETWORK\s*:\s*ActiveChainId\s*=\s*97\b/.test(network)) {
  findings.push(
    finding({
      id: 'P4-FALLBACK',
      severity: 'BLOCKER',
      rule: '🔒 rules.md §1 (amended, ADR-027): an unreadable network preference never resolves toward real money',
      evidence: 'popup/settings/network.ts does not set FALLBACK_NETWORK to 97',
      fix: 'Restore FALLBACK_NETWORK = 97. Fresh installs may default to mainnet; failure states may not.',
    }),
  );
}

// 🔒 …and the fallback must actually be REACHED on the unreadable paths. A correct constant with
// no caller is decoration: `readInstallEra` is what distinguishes a wallet set up under v0.2+ from
// a v0.1.2 user whose preference was never written — without it both look identical (an absent key).
// ⚠️ Anchored on the CALL, not the identifier. `network.includes(...)` was tried first and a
// mutation test defeated it: replacing every call with a constant left the import line intact, so
// the substring still matched and the check passed on code that had lost the behaviour.
// ⚠️ RETARGETED 2026-08-18. This asserted `hasExistingVault(`, which was the ORIGINAL 1.10.1
// implementation and was wrong: onboarding writes the envelope before the network is ever read, so
// every user looked "existing" and ADR-027 had no effect. The check is retargeted, not relaxed —
// what it guards is unchanged, and it still fails if the unreadable paths stop consulting era.
if (!/await\s+readInstallEra\s*\(/.test(network)) {
  findings.push(
    finding({
      id: 'P4-FALLBACK-UNUSED',
      severity: 'BLOCKER',
      rule: '🔒 the existing-wallet fallback must be reachable, not merely declared',
      evidence: 'network.ts never calls readInstallEra — it cannot tell a v0.2+ wallet from a v0.1.2 user',
      fix: 'Route every unreadable-preference branch through readInstallEra(storage).',
    }),
  );
}
if (!/SIGN_CAPABLE[\s\S]{0,120}\b56\b[\s\S]{0,20}\b97\b|SIGN_CAPABLE[\s\S]{0,120}\b97\b/.test(registry)) {
  findings.push(
    finding({
      id: 'P4-ALLOWLIST',
      severity: 'HIGH',
      rule: 'the sign-capable chain allowlist must remain explicit and narrow',
      evidence: 'chains/registry.ts SIGN_CAPABLE not found in the expected shape',
      fix: 'Verify the allowlist by hand; the worker refuses non-allowlisted chains.',
    }),
  );
}

writePass('pass4-behaviour', findings);
