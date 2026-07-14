/**
 * 🔒 THE BUNDLE BOUNDARY — proven against the artefacts that actually ship.
 *   - phases.md 1.2 DONE: "zero crypto code imported on the main thread"
 *   - ADR-014: the crypto worker has no network access, so it has nowhere to send keys
 *
 * ESLint enforces the IMPORT rule; only the built bundle proves what SHIPPED.
 *
 * ⚠️ HOW NOT TO WRITE THIS TEST — two ways I got this wrong before landing it:
 *  1. Do NOT grep for words like "Mnemonic" / "argon2" / "wordlist". They legitimately appear in
 *     the popup as a method name (`revealMnemonic`), a Zod literal (`alg: 'argon2id'` — the popup
 *     validates envelopes), and UI copy ("not in the BIP-39 wordlist"). That test cries wolf.
 *  2. Do NOT grep for identifiers like `SigningKey` or `HDNodeWallet`. The bundle is MINIFIED;
 *     class names are mangled away, so the assertion silently tests nothing.
 *
 * Anchor on things a minifier CANNOT touch: cryptographic constants and data payloads. The
 * secp256k1 field prime is either in a bundle or it isn't — there is no ambiguity, and no
 * amount of renaming makes it disappear.
 */
import { expect, test } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const assetsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/assets');

function bundle(prefix: string): string {
  const file = readdirSync(assetsDir).find((f) => f.startsWith(prefix) && f.endsWith('.js'));
  expect(file, `no ${prefix}* bundle in dist/assets — run \`pnpm build\` first`).toBeDefined();
  return readFileSync(path.join(assetsDir, file ?? ''), 'utf8');
}

/** secp256k1 field prime — the curve ECDSA signs on. Survives any minifier. */
const SECP256K1_PRIME = 'fffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f';
/** secp256k1 group order. */
const SECP256K1_ORDER = 'fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141';
/** A fragment of ethers' compressed BIP-39 English wordlist. */
const BIP39_PAYLOAD = '0erleonalorenseince';

/** Everything that means "key material is handled here". */
const KEY_MACHINERY = [SECP256K1_PRIME, SECP256K1_ORDER, BIP39_PAYLOAD, 'WebAssembly'];

test('🔒 the popup bundle carries NO key machinery — no curve, no wordlist, no WASM', () => {
  const popup = bundle('popup.html-');
  for (const marker of KEY_MACHINERY) {
    expect(popup.includes(marker), `popup bundle must not contain ${marker.slice(0, 24)}…`).toBe(
      false,
    );
  }
});

test('🔒 the crypto worker DOES carry it (it is the vault — the inverse must hold too)', () => {
  // Without this, the popup check could go green for the WRONG reason: if someone deleted the
  // crypto entirely, "no secp256k1 in the popup" would still pass. Assert it lives where it should.
  const worker = bundle('crypto.worker-');
  for (const marker of KEY_MACHINERY) {
    expect(worker.includes(marker), `worker bundle must contain ${marker.slice(0, 24)}…`).toBe(true);
  }
});

test('🔒 ADR-014: the crypto worker has NO network client — it has nowhere to send keys', () => {
  // This is what makes a compromised worker survivable. RPC lives on the main thread and moves
  // only public values (balances, gas, nonces, receipts, already-signed payloads). If a JSON-RPC
  // client ever lands in the vault, the vault gains an exfiltration channel. It must not.
  const worker = bundle('crypto.worker-');
  for (const method of ['eth_sendRawTransaction', 'eth_getBalance', 'eth_call', 'eth_estimateGas']) {
    expect(worker.includes(method), `worker must not contain a ${method} client`).toBe(false);
  }
});
