/**
 * PASS 2 — user-data privacy. The category that rejected us on 2026-08-07.
 *
 * Builds an egress inventory from the SHIPPED BUNDLE (not just source — source can lie about what
 * survives tree-shaking) and asserts every destination is disclosed in the public privacy policy.
 * An undisclosed host is a BLOCKER: that is precisely the clause we were rejected under.
 *
 * 🔒 It also asserts the codebase CANNOT support a "collects no data" certification. The history
 * proxy is a first-party server receiving wallet address + IP by default (ADR-020, SECURITY.md A7).
 * Ticking "does not collect user data" would be false, and false beats missing in how badly Google
 * treats it.
 *
 * ⚠️ Expect this pass to BLOCK today: qnovaa.com returns 402 DEPLOYMENT_DISABLED. That is the
 * correct result. A green Pass 2 while the policy is unreachable would mean the check is broken.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIST, OUT_DIR, ROOT, finding, readIf, run, walk, writePass } from './lib.mjs';

const findings = [];
const SITE = join(ROOT, '../qnovaa-site');

/**
 * Every host the extension may contact, and the disclosure it relies on.
 * 🔒 An entry here is a PROMISE that the privacy policy covers it. Adding a host without adding
 * its disclosure is the failure this pass exists to prevent — do not silence a finding by
 * appending to this list.
 */
const ALLOWED = [
  { host: 'bsc-dataseed.bnbchain.org', why: 'BSC mainnet RPC', discloses: /public RPC endpoints/i },
  { host: 'bsc-rpc.publicnode.com', why: 'BSC mainnet RPC', discloses: /public RPC endpoints/i },
  { host: 'binance.llamarpc.com', why: 'BSC mainnet RPC', discloses: /public RPC endpoints/i },
  { host: 'data-seed-prebsc-1-s1.bnbchain.org', why: 'BSC testnet RPC', discloses: /public RPC endpoints/i },
  { host: 'bsc-testnet-rpc.publicnode.com', why: 'BSC testnet RPC', discloses: /public RPC endpoints/i },
  { host: 'ethereum-rpc.publicnode.com', why: 'Ethereum RPC (read-only)', discloses: /public RPC endpoints/i },
  { host: 'eth.llamarpc.com', why: 'Ethereum RPC (read-only)', discloses: /public RPC endpoints/i },
  { host: 'polygon-bor-rpc.publicnode.com', why: 'Polygon RPC (read-only)', discloses: /public RPC endpoints/i },
  { host: 'polygon.llamarpc.com', why: 'Polygon RPC (read-only)', discloses: /public RPC endpoints/i },
  { host: 'api.etherscan.io', why: 'transaction history — direct, only with a user-supplied key', discloses: /explorer|etherscan/i },
  { host: 'history.qnovaa.com', why: 'QNovaa history proxy — first-party, ON by default', discloses: /proxy/i },
  { host: 'api.coingecko.com', why: 'fiat price display — OFF by default (balances.spec.ts:67 asserts zero requests)', discloses: /price/i },
];

/** Hosts that appear as user-clickable links, never as fetch targets. */
const LINK_ONLY = new Set(['bscscan.com', 'testnet.bscscan.com', 'etherscan.io', 'polygonscan.com', 'qnovaa.com']);

/**
 * Excluded explicitly, so every exclusion is auditable rather than accidental.
 *
 * ⚠️ The last group is the subtle one: `react.dev` and `www.npmjs.com` appear inside VENDORED
 * library code as documentation URLs in error messages ("visit react.dev for the full message").
 * They are string literals in thrown errors, never fetch targets. They are ignored because no
 * wallet would ever legitimately fetch them — if one of these ever became a real destination, that
 * is a supply-chain compromise and the egress inventory is the wrong tool to catch it.
 */
const IGNORE = [
  /\.example$/, /^abc/, /^localhost$/, /^127\./,
  /w3\.org$/, /schema\.org$/, /github\.com$/, /csrc\.nist\.gov$/, /nist\.gov$/,
  /^chrome\.google\.com$/, /sentry\.io$/,
  /^react\.dev$/, /^www\.npmjs\.com$/, /^legacy\.reactjs\.org$/, /^reactjs\.org$/,
];

// ── inventory: shipped bundle first, then source for provenance ─────────────
const hosts = new Map(); // host -> Set of file:line

function record(host, where) {
  if (IGNORE.some((re) => re.test(host))) return;
  if (!hosts.has(host)) hosts.set(host, new Set());
  hosts.get(host).add(where);
}

for (const file of walk(join(ROOT, 'apps/extension/src'))) {
  if (!/\.(ts|tsx)$/.test(file) || /\.(test|spec)\./.test(file)) continue;
  const src = readIf(file) ?? '';
  src.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
      record(m[1], `${file.replace(ROOT, '')}:${String(i + 1)}`);
    }
  });
}
for (const file of walk(join(ROOT, 'packages/core/src'))) {
  if (!/\.ts$/.test(file) || /\.(test|spec)\./.test(file)) continue;
  const src = readIf(file) ?? '';
  src.split('\n').forEach((line, i) => {
    for (const m of line.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
      record(m[1], `${file.replace(ROOT, '')}:${String(i + 1)}`);
    }
  });
}

// 🔒 The bundle is the authority — anything here actually ships.
const bundleHosts = new Set();
for (const file of walk(DIST)) {
  if (!/\.js$/.test(file)) continue;
  const code = readIf(file) ?? '';
  for (const m of code.matchAll(/https?:\/\/([a-zA-Z0-9.-]+)/g)) {
    const host = m[1];
    if (IGNORE.some((re) => re.test(host))) continue;
    bundleHosts.add(host);
    record(host, `dist/${file.split('/dist/')[1] ?? file}`);
  }
}

// ── every shipped host must be allowlisted AND disclosed ────────────────────
const policy = readIf(join(SITE, 'src/pages/Privacy.jsx'));
if (policy === null) {
  findings.push(
    finding({
      id: 'P2-POLICY-SRC',
      severity: 'HIGH',
      rule: 'the privacy policy source must be readable to verify disclosure',
      evidence: `${join(SITE, 'src/pages/Privacy.jsx')} not found`,
      fix: 'Clone qnovaa-site beside this repo, or run this pass from a checkout that has it.',
    }),
  );
}

for (const host of [...hosts.keys()].sort()) {
  if (LINK_ONLY.has(host)) continue;
  const entry = ALLOWED.find((a) => a.host === host);
  const shipped = bundleHosts.has(host);

  if (entry === undefined) {
    findings.push(
      finding({
        id: `P2-EGRESS-${host}`,
        severity: shipped ? 'BLOCKER' : 'HIGH',
        rule: 'every network destination must be allowlisted and disclosed in the privacy policy',
        evidence: `${host} at ${[...hosts.get(host)].slice(0, 3).join(', ')}${shipped ? ' (IN THE SHIPPED BUNDLE)' : ''}`,
        fix: `Either remove the call, or add ${host} to ALLOWED in pass2 AND disclose it in the privacy policy.`,
      }),
    );
    continue;
  }
  if (policy !== null && !entry.discloses.test(policy)) {
    findings.push(
      finding({
        id: `P2-UNDISCLOSED-${host}`,
        severity: 'BLOCKER',
        rule: 'an allowlisted destination must actually appear in the published policy',
        evidence: `${host} (${entry.why}) — policy has no text matching ${String(entry.discloses)}`,
        fix: `Add ${host}'s data flow to qnovaa-site/src/pages/Privacy.jsx.`,
      }),
    );
  }
}

// ── 🔒 the certification the code cannot support ────────────────────────────
const NO_COLLECT = /(collects?|collect)\s+no\s+(user\s+)?data|does not collect or use user data|we collect nothing/i;
/**
 * ⚠️ Context must be a WINDOW, not a line. Markdown wraps at ~100 chars, so a disclaimer like
 * "…would be false" routinely lands on the line AFTER the phrase it disqualifies. Checking a
 * single line produced two false positives on documents that exist to FORBID the claim — which
 * would have trained us to ignore this finding, the worst outcome for a BLOCKER.
 */
const DISCLAIMER = /do not tick|never|would be false|cannot|must not|careless|\bfalse\b/i;

for (const rel of ['store-listing.md', 'RELEASE.md', 'SECURITY.md']) {
  const text = readIf(join(ROOT, rel)) ?? '';
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    // 🔒 Strip markdown emphasis first: `Do **not** tick` does not literally contain "do not tick",
    // and that one pair of asterisks was enough to make a correct document look like a violation.
    const context = lines
      .slice(Math.max(0, i - 2), i + 3)
      .join(' ')
      .replace(/[*_`]/g, '');
    if (NO_COLLECT.test(line) && !DISCLAIMER.test(context)) {
      findings.push(
        finding({
          id: 'P2-NOCOLLECT',
          severity: 'BLOCKER',
          rule: '🔒 the history proxy receives address + IP by default — "collects no data" is false',
          evidence: `${rel}:${String(i + 1)} — ${line.trim().slice(0, 90)}`,
          fix: 'Remove the claim. Certify "Yes → User activity" per store-listing.md §4.',
        }),
      );
    }
  });
}

// ── the live policy URL, asserted on BODY not status ────────────────────────
const check = run('node', [join(SITE, 'scripts/check-privacy.mjs')], { cwd: SITE, timeout: 60_000 });
if (!check.ok) {
  findings.push(
    finding({
      id: 'P2-POLICY-LIVE',
      severity: 'BLOCKER',
      rule: 'the published privacy policy must be reachable and readable WITHOUT JavaScript',
      // ESC is built from its code point rather than written literally: a raw \x1b in a regex
      // trips `no-control-regex`, and disabling the rule would suppress it for the whole file
      // including somewhere it might genuinely matter.
      evidence: check.out
        .replace(new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g'), '')
        .trim()
        .split('\n')
        .filter(Boolean)
        .slice(-4)
        .join(' | '),
      fix: 'Restore the qnovaa.com deployment, then re-run. This is the exact clause of the 2026-08-07 rejection.',
    }),
  );
}

// ── the disclosure document the dashboard form mirrors ──────────────────────
writeFileSync(
  join(OUT_DIR, 'data-disclosure.md'),
  `# Data disclosure — generated by \`pnpm compliance\`

Mirrors the Chrome Web Store **Privacy practices → Data usage** form. Regenerate rather than edit.

🔒 **"Does this item collect or use user data?" → YES.** The history proxy is a QNovaa-operated
server that receives the wallet address and originating IP, ON by default (ADR-020). Certifying
"no" would be false. Tick **User activity** only.

## Destinations the shipped extension can contact

| Host | Purpose | Default |
|---|---|---|
${ALLOWED.map((a) => `| \`${a.host}\` | ${a.why} | ${/OFF by default/.test(a.why) ? 'off' : 'on'} |`).join('\n')}

Link-only (rendered as user-clickable \`<a href>\`, never fetched): ${[...LINK_ONLY].map((h) => `\`${h}\``).join(', ')}.

Sentry is not listed above because its host is not a literal — it is derived at runtime from
\`VITE_SENTRY_DSN\` (\`telemetry/report.ts:57\`) and no-ops when unset, which is the default.

## Hosts actually present in the built bundle

${[...bundleHosts].sort().map((h) => `- \`${h}\``).join('\n') || '- (none)'}
`,
);

writePass('pass2-privacy', findings);
