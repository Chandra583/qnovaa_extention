/**
 * 🔒 THE BUNDLE BOUNDARY — proven against the artefacts that actually ship.
 *   - phases.md 1.2 DONE: "zero crypto code imported on the main thread"
 *   - ADR-014: the crypto worker has no network access, so it has nowhere to send keys
 *
 * ESLint enforces the IMPORT rule; only the built bundle proves what SHIPPED.
 *
 * ⚠️ HOW NOT TO WRITE THIS TEST — three ways I got it wrong before it worked:
 *  1. Do NOT grep for words like "Mnemonic" / "argon2" / "wordlist". They legitimately appear on
 *     the main thread as a method name (`revealMnemonic`), a Zod literal (`alg: 'argon2id'` — the
 *     popup validates envelopes), and UI copy ("not in the BIP-39 wordlist"). That test cries wolf.
 *  2. Do NOT grep for identifiers like `SigningKey`. The bundle is MINIFIED; class names are
 *     mangled away, so the assertion silently tests nothing.
 *  3. Do NOT read only the entry chunk. Rollup splits shared code into COMMON chunks — the popup
 *     entry is ~7 kB and pulls a ~270 kB shared chunk alongside it. Reading just the entry means
 *     asserting against a stub and passing for the wrong reason.
 *
 * So: parse the HTML for EVERY script it loads, concatenate them, and anchor on things a minifier
 * cannot touch — cryptographic constants and data payloads. The secp256k1 field prime is either
 * in a bundle or it isn't.
 */
import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');

/** Everything a page actually executes: its entry chunk plus every shared chunk it pulls in. */
function pageCode(htmlFile: string): string {
  const html = readFileSync(path.join(distDir, htmlFile), 'utf8');
  const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1] ?? '');
  expect(refs.length, `${htmlFile} references no scripts — the parse is broken`).toBeGreaterThan(0);
  return refs.map((ref) => readFileSync(path.join(distDir, ref), 'utf8')).join('\n');
}

function workerCode(): string {
  const file = readdirSync(path.join(distDir, 'assets')).find(
    (f) => f.startsWith('crypto.worker-') && f.endsWith('.js'),
  );
  expect(file, 'no crypto.worker bundle — run `pnpm build`').toBeDefined();
  return readFileSync(path.join(distDir, 'assets', file ?? ''), 'utf8');
}

/** secp256k1 field prime — the curve ECDSA signs on. Survives any minifier. */
const SECP256K1_PRIME = 'fffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f';
/** secp256k1 group order. */
const SECP256K1_ORDER = 'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141';
/** A fragment of ethers' compressed BIP-39 English wordlist. */
const BIP39_PAYLOAD = '0erleonalorenseince';
/**
 * ML-DSA-44's modulus q (FIPS-204). A numeric literal, so it survives minification — the anchoring
 * discipline this file's header insists on. Added with PQ Lab (ADR-022): the popup now has a
 * post-quantum SCREEN, and this proves it did not gain post-quantum CRYPTO.
 */
const MLDSA_Q = '8380417';

/** Everything that means "key material is handled here". */
const KEY_MACHINERY = [SECP256K1_PRIME, SECP256K1_ORDER, BIP39_PAYLOAD, MLDSA_Q, 'WebAssembly'];

for (const page of ['popup.html', 'onboarding.html']) {
  test(`🔒 ${page} carries NO key machinery — no curve, no wordlist, no WASM`, () => {
    const code = pageCode(page);
    // Sanity: we must be reading the REAL bundle, not a 7 kB stub (mistake #3 above).
    expect(code.length, `${page} bundle looks too small — are we missing a shared chunk?`).toBeGreaterThan(50_000);
    for (const marker of KEY_MACHINERY) {
      expect(code.includes(marker), `${page} must not contain ${marker.slice(0, 24)}…`).toBe(false);
    }
  });
}

test('🔒 the QR library ships its RENDER path only — no CLI (yargs) or PNG (pngjs) code', () => {
  // `qrcode` declares yargs (CLI arg parser) and pngjs (PNG file output) as dependencies. A popup
  // that renders an address to <rect>s reaches NEITHER — but that must be PROVEN, not assumed,
  // because unused dependency code is unaudited attack surface in a wallet. If Vite ever stops
  // tree-shaking them, this fails and we switch to a zero-dep QR lib.
  for (const page of ['popup.html', 'onboarding.html']) {
    const code = pageCode(page);
    for (const marker of ['yargs', 'pngjs']) {
      expect(code.includes(marker), `${page} must not ship qrcode's ${marker} code`).toBe(false);
    }
  }
});

test('🔒 the crypto worker DOES carry it (it is the vault — the inverse must hold too)', () => {
  // Without this, the main-thread checks could go green for the WRONG reason: if someone deleted
  // the crypto entirely, "no secp256k1 in the popup" would still pass.
  const worker = workerCode();
  for (const marker of KEY_MACHINERY) {
    expect(worker.includes(marker), `worker must contain ${marker.slice(0, 24)}…`).toBe(true);
  }
});

test('🔒 ADR-014: the crypto worker has NO network client — it has nowhere to send keys', () => {
  // This is what makes a compromised worker survivable. RPC lives on the main thread and moves
  // only public values. If a JSON-RPC client ever lands in the vault, the vault gains an
  // exfiltration channel. It must not.
  const worker = workerCode();
  for (const method of ['eth_sendRawTransaction', 'eth_getBalance', 'eth_call', 'eth_estimateGas', 'eth_getCode']) {
    expect(worker.includes(method), `worker must not contain a ${method} client`).toBe(false);
  }
});

test('🔒 ADR-018: the crypto worker has no EXPLORER client either (1.5.7 + 1.5.8)', () => {
  // The history client is a second network client, so ADR-014 applies to it identically: the
  // vault must not learn how to reach the internet by any route. It also carries the user's API
  // key, which has no business anywhere near key material. `tokentx` (1.5.8) is the same client,
  // held to the same bar.
  const worker = workerCode();
  for (const marker of ['api.etherscan.io', 'txlist', 'tokentx']) {
    expect(worker.includes(marker), `worker must not contain ${marker}`).toBe(false);
  }
});

test('🔒 …and the popup DOES carry the explorer client — the inverse, per this file’s own lesson', () => {
  // Mirrors the KEY_MACHINERY inverse above. Without this, "no api.etherscan.io in the worker"
  // would pass just as happily if 1.5.7/1.5.8 had never been built, or had been silently
  // tree-shaken out of the shipped popup.
  const code = pageCode('popup.html');
  for (const marker of ['api.etherscan.io', 'txlist', 'tokentx']) {
    expect(code.includes(marker), `popup must contain the history client's ${marker}`).toBe(true);
  }
});
