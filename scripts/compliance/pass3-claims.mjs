/**
 * PASS 3 — content & claims.
 *
 * The claims authority is `claims.md`, with `rules.md` §3 (mirrored in CLAUDE.md §3) canonical for
 * DECISIONS and SECURITY.md A7 canonical for the proxy flow.
 *
 * ⚠️ AMENDED 2026-08-18 (task 1.11.7). This header used to read "🔒 There is no claims.md — do not
 * invent one; §3 is the table that governs." That was right while §3's handful of rows was the whole
 * surface. Step 1.11 added copy that makes trust assertions about specific contracts — what
 * `Unverified` vouches for, what a duplicate symbol does and does not imply — which is more than a
 * decisions table should carry. The note was amended rather than ignored, in the same commit that
 * created the file, together with `rules.md` §3.
 *
 * 🔒 The regexes stay HERE, not in the doc. Regexes belong in code. What the doc owns is the
 * REASON each phrase is banned, and `P3-CLAIMS-DRIFT` below makes the two agree — a phrase
 * documented without a rule, or a rule without documentation, is a finding. Without that check
 * `claims.md` would be a file people stop reading.
 *
 * Until now this was a copy-paste bash block in store-listing.md §5 that scanned exactly one file,
 * plus `pqlab.spec.ts:53-55` covering one screen and two phrases. Everything else — the manifest
 * description that IS the store Summary, the in-app copy, the whole detailed listing — was
 * unchecked.
 *
 * ⚠️ THE HARD PART IS NOT MATCHING, IT IS NOT MIS-MATCHING. Our own listing says *"anyone selling
 * you 'quantum-proof' … is describing something that does not exist"* — a repudiation, not a
 * claim. A scanner that flags it is a scanner that gets switched off. Every rule below looks at
 * surrounding context before it fires.
 */
import { join } from 'node:path';
import { ROOT, finding, readIf, walk, writePass } from './lib.mjs';

const findings = [];

/**
 * Each rule: the phrase, why it is banned, and the context that makes an occurrence legitimate.
 * `severity` is the base; anything in the PUBLIC listing is escalated to BLOCKER below.
 */
const RULES = [
  {
    id: 'quantum-proof',
    re: /quantum[- ]proof|quantum[- ]safe/i,
    rule: '🔒 rules.md §3: "quantum-READY, never quantum-proof" — funds are ECDSA-secured (tx/sign.ts:34)',
    ok: /never|not|anyone selling|cannot|does not exist|forbidden|banned|avoid|instead of|rather than|❌/i,
    severity: 'HIGH',
  },
  {
    id: 'verified-on-chain',
    re: /verified on[- ]chain|on[- ]chain verification/i,
    rule: '🔒 rules.md §3 + ADR-025: no PQ scheme is verified on-chain, and none is scheduled',
    ok: /never|not|dropped|no longer|cannot|must not|forbidden|❌|would be|until/i,
    severity: 'HIGH',
  },
  {
    id: 'fips206-final',
    re: /FIPS[- ]?206[^.]{0,40}\b(final|finali[sz]ed|standard)\b|\b(final|finali[sz]ed)\b[^.]{0,30}FIPS[- ]?206/i,
    rule: '🔒 rules.md §3: FIPS 206 is a DRAFT. Never written as finalized, anywhere',
    ok: /draft|not\b|never|in process|remains/i,
    severity: 'HIGH',
  },
  {
    id: 'military-grade',
    re: /military[- ]grade|unbreakable|bank[- ]grade|uncrackable|100% secure/i,
    rule: 'unfalsifiable security superlative — product.md §8 calls overclaiming a fireable offence',
    ok: /never|not\b|❌|forbidden|avoid/i,
    severity: 'HIGH',
  },
  {
    id: 'fips-validated',
    re: /FIPS[- ]validated|FIPS[- ]certified/i,
    rule: '🔒 rules.md §3: liboqs/@noble are NOT FIPS-validated; never describe them as such',
    ok: /not\b|never|no[nt][- ]/i,
    severity: 'HIGH',
  },
  {
    id: 'retired-names',
    re: /\bQWallet\b|\bNovaWallet\b/i,
    rule: '🔒 rules.md §3: product is QNovaa, token is QNC. Retired names must not reappear',
    ok: /retired|renamed|former|no longer|archive|dropped|pre-rewrite|never/i,
    severity: 'MED',
  },
  {
    id: 'placeholder',
    // ⚠️ Deliberately NOT matching the bare word "placeholder": `placeholder="Passphrase"` is a
    // legitimate HTML attribute and matching it produced ten false positives on correct code.
    // A scanner that cries wolf ten times is a scanner nobody reads.
    re: /\bTODO\b|\bFIXME\b|\bLorem ipsum\b|\bTBD\b/,
    rule: 'unfinished placeholder text must never reach a user-visible string',
    ok: null,
    severity: 'MED',
  },
];

/** Surfaces the public sees. `public: true` escalates every hit to BLOCKER. */
const SURFACES = [
  { path: 'apps/extension/dist/manifest.json', label: 'manifest (store Summary)', public: true, jsonStrings: true },
  { path: 'store-listing.md', label: 'store listing copy', public: true },
];

function scan(text, label, isPublic, sourcePath) {
  const lines = text.split('\n');
  // 🔒 Fenced code blocks are SKIPPED in markdown. store-listing.md §5 contains the pre-submit
  // grep — a literal `'quantum-proof|military-grade'` regex — which is checking machinery, not a
  // claim. Flagging the checker for containing the thing it checks for is exactly the kind of
  // false positive that gets a compliance tool disabled.
  let inFence = false;
  lines.forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (inFence) return;
    // Context window, emphasis stripped — same lesson as Pass 2: `**not**` is still "not".
    const context = lines
      .slice(Math.max(0, i - 2), i + 3)
      .join(' ')
      .replace(/[*_`]/g, '');
    for (const r of RULES) {
      if (!r.re.test(line)) continue;
      if (r.ok !== null && r.ok.test(context)) continue; // a repudiation, not a claim
      findings.push(
        finding({
          id: `P3-${r.id}`,
          severity: isPublic ? 'BLOCKER' : r.severity,
          rule: r.rule,
          evidence: `${sourcePath}:${String(i + 1)} (${label}) — ${line.trim().slice(0, 100)}`,
          fix: 'Remove or rephrase. If the occurrence is a deliberate repudiation, make that explicit '
            + 'in the same sentence so the scanner and a human reader both see it.',
        }),
      );
    }
  });
}

for (const s of SURFACES) {
  const raw = readIf(join(ROOT, s.path));
  if (raw === null) continue;
  if (s.jsonStrings === true) {
    // Only user-visible manifest strings; keys and paths are not copy.
    const m = JSON.parse(raw);
    const copy = [m.name, m.description, m.action?.default_title].filter((v) => typeof v === 'string');
    scan(copy.join('\n'), s.label, s.public, s.path);
  } else {
    scan(raw, s.label, s.public, s.path);
  }
}

// ── in-extension user-visible copy ──────────────────────────────────────────
// JSX text and string literals in the popup/onboarding. Not public-listing severity, but a user
// reads it and a reviewer screenshots it.
for (const dir of ['apps/extension/src/popup', 'apps/extension/src/onboarding']) {
  for (const file of walk(join(ROOT, dir))) {
    if (!/\.tsx?$/.test(file) || /\.(test|spec)\./.test(file)) continue;
    scan(readIf(file) ?? '', 'in-app copy', false, file.replace(ROOT, ''));
  }
}

// ── the pinned PQ Lab claim must not drift ──────────────────────────────────
// It is asserted by exact match in pqlab.spec.ts; this catches a change to the constant itself.
/**
 * 🔒 CLAIMS-DOC DRIFT. Every rule id above must be documented in `claims.md`, and every banned id
 * documented there must have a rule here. A guardrail doc that has silently diverged from its
 * enforcement is worse than no doc: it reads as authoritative while being wrong.
 */
const claimsDoc = readIf(join(ROOT, 'claims.md'));
if (claimsDoc === null) {
  findings.push(
    finding({
      id: 'P3-CLAIMS-MISSING',
      severity: 'BLOCKER',
      rule: '🔒 claims.md is the claims authority (1.11.7) — pass 3 cannot verify copy without it',
      evidence: 'claims.md not found at the repo root',
      fix: 'Restore claims.md, or move the authority back to rules.md §3 and amend this pass.',
    }),
  );
} else {
  const documented = new Set(
    [...claimsDoc.matchAll(/^\|\s*`([a-z0-9-]+)`\s*\|/gmu)].map((m) => m[1]),
  );
  for (const rule of RULES) {
    if (!documented.has(rule.id)) {
      findings.push(
        finding({
          id: 'P3-CLAIMS-DRIFT',
          severity: 'MED',
          rule: '🔒 every enforced banned phrase must be documented in claims.md §1, with its reason',
          evidence: `pass 3 enforces "${rule.id}" but claims.md does not document it`,
          fix: `Add a row for \`${rule.id}\` to claims.md §1 explaining why the phrase is banned.`,
        }),
      );
    }
  }
  const enforced = new Set(RULES.map((r) => r.id));
  for (const id of documented) {
    if (!enforced.has(id)) {
      findings.push(
        finding({
          id: 'P3-CLAIMS-DRIFT',
          severity: 'MED',
          rule: '🔒 a phrase documented as banned must actually be enforced — otherwise it is a wish',
          evidence: `claims.md documents "${id}" but pass 3 has no rule for it`,
          fix: `Add a RULES entry for "${id}" here, or remove the row from claims.md §1.`,
        }),
      );
    }
  }
}

const EXPECTED_CLAIM = 'ML-DSA-44 hybrid signing, verified in-wallet.';
const pqlab = readIf(join(ROOT, 'apps/extension/src/popup/labs/PqLabScreen.tsx')) ?? '';
if (pqlab !== '' && !pqlab.includes(EXPECTED_CLAIM)) {
  findings.push(
    finding({
      id: 'P3-CLAIM-DRIFT',
      severity: 'BLOCKER',
      rule: '🔒 the sanctioned PQ claim is pinned (ADR-022) and asserted by exact match in e2e',
      evidence: `PqLabScreen.tsx no longer contains "${EXPECTED_CLAIM}"`,
      fix: 'Restore the claim, or change it deliberately in ADR + constant + e2e + this pass together.',
    }),
  );
}

writePass('pass3-claims', findings);
