/** AES-256-GCM: round-trip, fresh IV, and authentication (tamper + AAD mismatch). */
import { describe, expect, it } from 'vitest';
import { aesGcmDecrypt, aesGcmEncrypt } from './aes';
import { randomBytes } from './random';
import { bytesToBase64, bytesToUtf8, utf8ToBytes } from './bytes';

describe('aesGcm', () => {
  it('round-trips with AAD', async () => {
    const key = randomBytes(32);
    const aad = utf8ToBytes('meta');
    const { iv, ct } = await aesGcmEncrypt(key, utf8ToBytes('secret'), aad);
    expect(bytesToUtf8(await aesGcmDecrypt(key, iv, ct, aad))).toBe('secret');
  });

  it('uses a fresh IV every encryption', async () => {
    const key = randomBytes(32);
    const a = await aesGcmEncrypt(key, utf8ToBytes('x'));
    const b = await aesGcmEncrypt(key, utf8ToBytes('x'));
    expect(bytesToBase64(a.iv)).not.toBe(bytesToBase64(b.iv));
  });

  it('rejects a flipped ciphertext bit', async () => {
    const key = randomBytes(32);
    const { iv, ct } = await aesGcmEncrypt(key, utf8ToBytes('x'));
    ct[0] ^= 0x01;
    await expect(aesGcmDecrypt(key, iv, ct)).rejects.toThrow();
  });

  it('rejects a mismatched AAD', async () => {
    const key = randomBytes(32);
    const { iv, ct } = await aesGcmEncrypt(key, utf8ToBytes('x'), utf8ToBytes('a'));
    await expect(aesGcmDecrypt(key, iv, ct, utf8ToBytes('b'))).rejects.toThrow();
  });
});
