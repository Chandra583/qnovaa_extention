/**
 * VaultEnvelope (phases.md 1.2 DONE + 1.3 DONE): seal→open round-trip, wrong credential
 * fails, and any flipped bit (ciphertext or AAD) fails authentication. Uses ARGON2_TEST
 * for speed.
 *
 * 1.3 adds the additive PRF wrap: BOTH wraps cover the SAME vault secret, so either
 * credential opens the same payload — and 🔒 a PRF-only vault is impossible by construction.
 */
import { describe, expect, it } from 'vitest';
import { VaultAuthError, openVault, sealVault } from './envelope';
import { ARGON2_TEST } from '../kdf/argon2';
import { base64ToBytes, bytesToBase64, bytesToUtf8, utf8ToBytes } from '../crypto/bytes';
import type { PrfEnrollment, VaultCredential } from './protocol';

const PAYLOAD = utf8ToBytes(JSON.stringify({ phrase: 'secret words here', accounts: [] }));
const DESCS = ['01000000'];
const CRED_ID = 'Y3JlZC0x'; // base64, public
const PRF_SALT = bytesToBase64(new Uint8Array(32).fill(9)); // public domain separator

/** Imports raw bytes as an unexportable HKDF key — what the popup hands the worker. */
async function prfKey(fill: number): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', new Uint8Array(32).fill(fill), 'HKDF', false, [
    'deriveBits',
  ]);
}

async function enrollment(fill = 1): Promise<PrfEnrollment> {
  return { credentialId: CRED_ID, prfSalt: PRF_SALT, key: await prfKey(fill) };
}

async function prfCredential(fill = 1): Promise<VaultCredential> {
  return { kind: 'prf', credentialId: CRED_ID, key: await prfKey(fill) };
}

const pass = (passphrase: string): VaultCredential => ({ kind: 'pass', passphrase });

describe('VaultEnvelope v1 — passphrase wrap', () => {
  it('round-trips seal → open', async () => {
    const env = await sealVault(PAYLOAD, 'correct horse', DESCS, ARGON2_TEST);
    expect(env.v).toBe(1);
    expect(env.kdf.alg).toBe('argon2id');
    const opened = await openVault(env, pass('correct horse'));
    expect(bytesToUtf8(opened)).toBe(bytesToUtf8(PAYLOAD));
  });

  it('fails to open with the wrong passphrase', async () => {
    const env = await sealVault(PAYLOAD, 'right', DESCS, ARGON2_TEST);
    await expect(openVault(env, pass('wrong'))).rejects.toThrow();
  });

  it('fails when a ciphertext bit is flipped (tamper detection)', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST);
    const ct = base64ToBytes(env.ct);
    ct[0] ^= 0x01;
    await expect(openVault({ ...env, ct: bytesToBase64(ct) }, pass('pw'))).rejects.toThrow();
  });

  it('fails when the AAD descriptor set is altered', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST);
    const tampered = { ...env, aad: { v: 1 as const, descriptorSet: ['02000000'] } };
    await expect(openVault(tampered, pass('pw'))).rejects.toThrow();
  });

  it('uses a fresh salt + IV per seal', async () => {
    const a = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST);
    const b = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST);
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.iv).not.toBe(b.iv);
  });
});

describe('VaultEnvelope v1 — additive PRF wrap (task 1.3)', () => {
  it('seals BOTH wraps over the same vault secret', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    expect(env.wraps).toHaveLength(2);
    expect(env.wraps.map((w) => w.kind).sort()).toEqual(['pass', 'prf']);
  });

  it('opens with EITHER credential, yielding the identical payload', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    const viaPass = await openVault(env, pass('pw'));
    const viaPrf = await openVault(env, await prfCredential());
    expect(bytesToUtf8(viaPass)).toBe(bytesToUtf8(PAYLOAD));
    expect(bytesToUtf8(viaPrf)).toBe(bytesToUtf8(PAYLOAD));
  });

  it('🔒 a PRF-only vault is impossible — sealing without a passphrase throws', async () => {
    await expect(sealVault(PAYLOAD, '', DESCS, ARGON2_TEST, await enrollment())).rejects.toThrow(
      VaultAuthError,
    );
  });

  it('🔒 the WRONG PRF key fails authentication (not a silent wrong answer)', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment(1));
    await expect(openVault(env, await prfCredential(2))).rejects.toThrow();
  });

  it('rejects a PRF credential whose credentialId has no wrap', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    const stranger: VaultCredential = { kind: 'prf', credentialId: 'other', key: await prfKey(1) };
    await expect(openVault(env, stranger)).rejects.toThrow(VaultAuthError);
  });

  it('rejects a PRF credential against a passphrase-only vault', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST);
    await expect(openVault(env, await prfCredential())).rejects.toThrow(VaultAuthError);
  });

  it('fails when a bit of the prf wrappedKey is flipped', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    const wraps = env.wraps.map((w) => {
      if (w.kind !== 'prf') {
        return w;
      }
      const wrapped = base64ToBytes(w.wrappedKey);
      wrapped[0] ^= 0x01;
      return { ...w, wrappedKey: bytesToBase64(wrapped) };
    });
    await expect(openVault({ ...env, wraps }, await prfCredential())).rejects.toThrow();
  });

  it('each wrap gets its own fresh IV', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    const [passWrap, prfWrap] = env.wraps;
    expect(passWrap?.iv).not.toBe(prfWrap?.iv);
  });

  it('🔒 REJECTS a stripped prf wrap — no silent downgrade to the passphrase path', async () => {
    // The attack: an attacker with storage write access deletes the prf wrap, leaving a valid
    // passphrase-only envelope. The user is then asked to TYPE their passphrase (keyloggable)
    // instead of tapping a passkey (not keyloggable). The AAD binds the wrap set, so the
    // outer GCM tag fails and this is a hard error rather than a quiet downgrade.
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    const stripped = { ...env, wraps: env.wraps.filter((w) => w.kind === 'pass') };
    await expect(openVault(stripped, pass('pw'))).rejects.toThrow();
  });

  it('🔒 REJECTS a swapped credentialId (wrap-metadata tamper)', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    const wraps = env.wraps.map((w) =>
      w.kind === 'prf' ? { ...w, credentialId: 'ZXZpbA==' } : w,
    );
    // Even the CORRECT passphrase cannot open a tampered wrap set.
    await expect(openVault({ ...env, wraps }, pass('pw'))).rejects.toThrow();
  });

  it('🔒 REJECTS a swapped prfSalt (would silently re-point the PRF derivation)', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    const wraps = env.wraps.map((w) =>
      w.kind === 'prf' ? { ...w, prfSalt: bytesToBase64(new Uint8Array(32).fill(7)) } : w,
    );
    await expect(openVault({ ...env, wraps }, pass('pw'))).rejects.toThrow();
  });

  it('losing the authenticator is NOT a lockout — the passphrase still opens an intact vault', async () => {
    // The legitimate counterpart to the strip test: the wrap set is UNCHANGED, the prf wrap is
    // merely unusable (no authenticator). rules.md §3: the passphrase is always a recovery path.
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    expect(bytesToUtf8(await openVault(env, pass('pw')))).toBe(bytesToUtf8(PAYLOAD));
  });

  it('🔒 stores no secret material in the prf wrap — only public credentialId + salt', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST, await enrollment());
    const prfWrap = env.wraps.find((w) => w.kind === 'prf');
    expect(prfWrap).toBeDefined();
    // The wrap carries the wrapped secret and public metadata — never the KEK or PRF output.
    expect(Object.keys(prfWrap ?? {}).sort()).toEqual([
      'credentialId',
      'iv',
      'kind',
      'prfSalt',
      'wrappedKey',
    ]);
  });
});
