/**
 * FIPS-205 SLH-DSA-128s known-answer vector generator — the wallet side of the 1.9.2 compat check
 * (ADR-021 open question 1).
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
