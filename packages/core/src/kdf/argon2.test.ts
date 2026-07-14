/** Argon2id KEK derivation: deterministic per (passphrase, salt), 32 bytes out. */
import { describe, expect, it } from 'vitest';
import { ARGON2_TEST, deriveKek } from './argon2';
import { utf8ToBytes } from '../crypto/bytes';

const SALT = utf8ToBytes('saltsalt'); // ≥8 bytes

describe('deriveKek (argon2id)', () => {
  it('is deterministic for the same passphrase + salt and returns 32 bytes', async () => {
    const a = await deriveKek('pw', SALT, ARGON2_TEST);
    const b = await deriveKek('pw', SALT, ARGON2_TEST);
    expect(a).toHaveLength(32);
    expect([...a]).toEqual([...b]);
  });

  it('differs for a different passphrase', async () => {
    const a = await deriveKek('pw', SALT, ARGON2_TEST);
    const c = await deriveKek('other', SALT, ARGON2_TEST);
    expect([...a]).not.toEqual([...c]);
  });
});
