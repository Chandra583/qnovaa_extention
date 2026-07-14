/**
 * VaultEnvelope (phases.md 1.2 DONE): seal→open round-trip, wrong passphrase fails,
 * and any flipped bit (ciphertext or AAD) fails authentication. Uses ARGON2_TEST for speed.
 */
import { describe, expect, it } from 'vitest';
import { openVault, sealVault } from './envelope';
import { ARGON2_TEST } from '../kdf/argon2';
import { base64ToBytes, bytesToBase64, bytesToUtf8, utf8ToBytes } from '../crypto/bytes';

const PAYLOAD = utf8ToBytes(JSON.stringify({ phrase: 'secret words here', accounts: [] }));
const DESCS = ['01000000'];

describe('VaultEnvelope v1', () => {
  it('round-trips seal → open', async () => {
    const env = await sealVault(PAYLOAD, 'correct horse', DESCS, ARGON2_TEST);
    expect(env.v).toBe(1);
    expect(env.kdf.alg).toBe('argon2id');
    const opened = await openVault(env, 'correct horse');
    expect(bytesToUtf8(opened)).toBe(bytesToUtf8(PAYLOAD));
  });

  it('fails to open with the wrong passphrase', async () => {
    const env = await sealVault(PAYLOAD, 'right', DESCS, ARGON2_TEST);
    await expect(openVault(env, 'wrong')).rejects.toThrow();
  });

  it('fails when a ciphertext bit is flipped (tamper detection)', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST);
    const ct = base64ToBytes(env.ct);
    ct[0] ^= 0x01;
    await expect(openVault({ ...env, ct: bytesToBase64(ct) }, 'pw')).rejects.toThrow();
  });

  it('fails when the AAD descriptor set is altered', async () => {
    const env = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST);
    const tampered = { ...env, aad: { v: 1 as const, descriptorSet: ['02000000'] } };
    await expect(openVault(tampered, 'pw')).rejects.toThrow();
  });

  it('uses a fresh salt + IV per seal', async () => {
    const a = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST);
    const b = await sealVault(PAYLOAD, 'pw', DESCS, ARGON2_TEST);
    expect(a.kdf.salt).not.toBe(b.kdf.salt);
    expect(a.iv).not.toBe(b.iv);
  });
});
