/**
 * FIPS-204 ML-DSA-44 and FIPS-205 SLH-DSA-128s known-answer vector generator — the wallet side of
 * the on-chain verifier compatibility checks.
 *
 * History: written for the poqeth SLH-DSA check (ADR-021 q1), which came back INCOMPATIBLE and
 * killed that route (ADR-025, `kat-result.md`). Now also emits **ML-DSA-44** vectors for the
 * ZKNOX ETHDILITHIUM evaluation (`zknox-eval.md`) — hence the directory rename off `poqeth-kat`.
 *
 * 🔒 NOT PRODUCT CODE. This lives outside `packages/` and `apps/`, so it is not a pnpm workspace
 * member, is never bundled, and cannot reach `apps/extension/dist` (which is what
 * `package-release.mjs` zips). Same carve-out, and the same reason, as `history-proxy/`.
 *
 * Deterministic: a fixed seed and a fixed message, so two runs produce byte-identical output and
 * the vectors can be committed and diffed.
 *
 * RUN (from anywhere in the repo):
 *   node tools/poqeth-kat/generate-vectors.mjs
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

// @noble is a packages/core dependency and this file is outside every workspace, so Node cannot
// resolve it from here — module resolution follows the FILE's location, not the cwd. Resolve it
// against core's package.json explicitly. Deliberately NOT solved by adding a package.json here:
// this directory must stay a non-workspace, non-installable scratch tool.
const requireFromCore = createRequire(new URL('../../packages/core/package.json', import.meta.url));
const { slh_dsa_sha2_128s, slh_dsa_shake_128s } = await import(
  pathToFileURL(requireFromCore.resolve('@noble/post-quantum/slh-dsa.js')).href
);
const { ml_dsa44 } = await import(
  pathToFileURL(requireFromCore.resolve('@noble/post-quantum/ml-dsa.js')).href
);

const hex = (bytes) => Buffer.from(bytes).toString('hex');

/** Fixed, non-secret test seed. 48 B = 3n for n=16 (SK.seed ‖ SK.prf ‖ PK.seed), per FIPS-205. */
const SEED = new Uint8Array(48);
for (let i = 0; i < SEED.length; i++) SEED[i] = i;

const MESSAGE = new TextEncoder().encode('QNovaa FIPS-205 SLH-DSA-128s KAT v1');

for (const [name, alg] of [
  ['slh_dsa_sha2_128s', slh_dsa_sha2_128s],
  ['slh_dsa_shake_128s', slh_dsa_shake_128s],
]) {
  const { publicKey, secretKey } = alg.keygen(SEED);
  const signature = alg.sign(MESSAGE, secretKey);

  if (!alg.verify(signature, MESSAGE, publicKey)) {
    throw new Error(`${name}: self-verification failed — the vector is worthless, do not emit it`);
  }

  console.log(`## ${name}`);
  console.log(`lengths      ${JSON.stringify(alg.lengths)}`);
  console.log(`seed         ${hex(SEED)}`);
  console.log(`publicKey    ${hex(publicKey)}`);
  console.log(`message      ${hex(MESSAGE)}`);
  console.log(`signature    ${hex(signature.slice(0, 64))}… (${String(signature.length)} bytes)`);
  console.log('');
}

/**
 * 🔒 THE DISCRIMINATOR. FIPS-205 §10.2 prefixes the message with a domain separator and a context
 * string: M' = toByte(0,1) ‖ toByte(|ctx|,1) ‖ ctx ‖ M. Round-3 SPHINCS+ has NO context concept,
 * so a library that honours `context` — and rejects the signature when it is omitted — is final
 * FIPS-205, not the pre-final draft. This is the cheap check that settles which spec you hold.
 */
const ctx = new Uint8Array([0xaa, 0xbb, 0xcc]);
const kp = slh_dsa_sha2_128s.keygen(SEED);
const sigCtx = slh_dsa_sha2_128s.sign(MESSAGE, kp.secretKey, { context: ctx });
const withCtx = slh_dsa_sha2_128s.verify(sigCtx, MESSAGE, kp.publicKey, { context: ctx });
const withoutCtx = slh_dsa_sha2_128s.verify(sigCtx, MESSAGE, kp.publicKey);

console.log('## FIPS-205 domain-separator probe');
console.log(`verify with the same context : ${String(withCtx)}   (expect true)`);
console.log(`verify with no context       : ${String(withoutCtx)}   (expect false)`);
console.log(
  withCtx && !withoutCtx
    ? 'VERDICT: context is honoured → final FIPS-205, not round-3 SPHINCS+.'
    : 'VERDICT: context NOT honoured → this is NOT final FIPS-205. Stop and re-check the library.',
);

/* =============================================================================
 * ML-DSA-44 (FIPS 204) — for the ZKNOX ETHDILITHIUM verifier (`zknox-eval.md`).
 *
 * 🔒 Asserts the exact shape `ZKNOX_dilithium.sol` parses, so a @noble upgrade that changed the
 * encoding would fail HERE rather than as an opaque on-chain `false`:
 *     require(signature.length == 2420)
 *     cTilde = slice(sig, 0, 32) · z = slice(sig, 32, 2304) · h = slice(sig, 2336, 84)
 * ========================================================================== */
const MLDSA_SEED = new Uint8Array(32);
for (let i = 0; i < MLDSA_SEED.length; i++) MLDSA_SEED[i] = i;

const mlKp = ml_dsa44.keygen(MLDSA_SEED);
const mlSig = ml_dsa44.sign(MESSAGE, mlKp.secretKey);

if (mlSig.length !== 2420) throw new Error(`ML-DSA-44 signature must be 2420 B, got ${String(mlSig.length)}`);
if (mlKp.publicKey.length !== 1312) throw new Error(`ML-DSA-44 pk must be 1312 B, got ${String(mlKp.publicKey.length)}`);
if (!ml_dsa44.verify(mlSig, MESSAGE, mlKp.publicKey)) throw new Error('ML-DSA-44 self-verification failed');

console.log('## ml_dsa44 (FIPS 204) — ZKNOX ETHDILITHIUM candidate');
console.log(`lengths      ${JSON.stringify(ml_dsa44.lengths)}`);
console.log(`seed         ${hex(MLDSA_SEED)}`);
console.log(`message      ${hex(MESSAGE)}`);
console.log(`publicKey    ${hex(mlKp.publicKey)}`);
console.log(`  rho  [0,32)   ${hex(mlKp.publicKey.slice(0, 32))}`);
console.log(`  t1   [32,1312) ${String(mlKp.publicKey.length - 32)} bytes`);
console.log(`signature    ${hex(mlSig)}`);
console.log(`  cTilde [0,32)      ${hex(mlSig.slice(0, 32))}`);
console.log(`  z      [32,2336)   ${String(mlSig.slice(32, 2336).length)} bytes`);
console.log(`  h      [2336,2420) ${hex(mlSig.slice(2336, 2420))}`);
console.log('');

/**
 * 🔒 The same FIPS-204 §5.2 domain separator ZKNOX_dilithium.sol builds:
 *     bytes memory mPrime = abi.encodePacked(bytes1(0), bytes1(uint8(ctx.length)), ctx, m);
 * If @noble honours ctx and the contract prefixes it identically, the two agree on what is signed.
 */
const mlCtx = new Uint8Array([0xaa, 0xbb, 0xcc]);
const mlSigCtx = ml_dsa44.sign(MESSAGE, mlKp.secretKey, { context: mlCtx });
const mlWith = ml_dsa44.verify(mlSigCtx, MESSAGE, mlKp.publicKey, { context: mlCtx });
const mlWithout = ml_dsa44.verify(mlSigCtx, MESSAGE, mlKp.publicKey);

console.log('## ML-DSA-44 FIPS-204 domain-separator probe');
console.log(`ctx = 0xaabbcc  → verify with ctx: ${String(mlWith)} (expect true) · without: ${String(mlWithout)} (expect false)`);
console.log(
  mlWith && !mlWithout
    ? "VERDICT: matches ZKNOX_dilithium.sol's mPrime = 0x00 ‖ len(ctx) ‖ ctx ‖ m."
    : 'VERDICT: domain separator MISMATCH — do not proceed to on-chain integration.',
);

/**
 * `--json <path>` dumps the ML-DSA-44 vectors for `onchain/build-crosscheck.py`, which expands the
 * public key and emits a Foundry test. Printing stays the default so the tool is still a one-shot
 * human-readable check.
 */
const jsonFlag = process.argv.indexOf('--json');
if (jsonFlag !== -1) {
  const out = process.argv[jsonFlag + 1];
  if (out === undefined) throw new Error('--json needs a path');
  const { writeFileSync } = await import('node:fs');
  writeFileSync(out, `${JSON.stringify({ publicKey: hex(mlKp.publicKey), message: hex(MESSAGE), signature: hex(mlSig) }, null, 1)}\n`);
  console.log(`\nwrote ${out}`);
}
