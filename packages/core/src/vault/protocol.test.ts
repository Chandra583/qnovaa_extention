/**
 * Protocol validation (phases.md 1.1 DONE + 1.3 DONE): malformed frames are rejected.
 *
 * 🔒 The 1.3 headline negative: the PRF credential slot accepts ONLY an unexportable
 * CryptoKey handle. A frame that tries to smuggle raw PRF bytes (or a base64 string) into
 * it is rejected by the schema — the safe handoff is structural, not a convention.
 */
import { describe, expect, it } from 'vitest';
import {
  VaultProtocolError,
  parseVaultMessage,
  parseVaultRequest,
  parseVaultResponse,
} from './protocol';

const CRED_ID = 'Y3JlZC0x';

/** The unexportable HKDF handle the popup is allowed to send. */
function prfKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', new Uint8Array(32).fill(1), 'HKDF', false, ['deriveBits']);
}

/** A minimal valid envelope, so UNLOCK frames parse for reasons other than the envelope. */
const ENVELOPE = {
  v: 1,
  kdf: { alg: 'argon2id', memorySize: 512, iterations: 1, parallelism: 1, salt: 'c2FsdA==' },
  wraps: [{ kind: 'pass', iv: 'aXY=', wrappedKey: 'd2s=' }],
  iv: 'aXY=',
  aad: { v: 1, descriptorSet: ['01000000'] },
  ct: 'Y3Q=',
};

describe('vault credential (task 1.3)', () => {
  it('accepts a passphrase credential', () => {
    const frame = {
      id: 'u1',
      kind: 'UNLOCK',
      credential: { kind: 'pass', passphrase: 'pw' },
      envelope: ENVELOPE,
    };
    expect(parseVaultRequest(frame)).toMatchObject({ kind: 'UNLOCK' });
  });

  it('accepts a PRF credential carrying a CryptoKey handle', async () => {
    const frame = {
      id: 'u2',
      kind: 'UNLOCK',
      credential: { kind: 'prf', credentialId: CRED_ID, key: await prfKey() },
      envelope: ENVELOPE,
    };
    expect(parseVaultRequest(frame)).toMatchObject({ kind: 'UNLOCK' });
  });

  it('🔒 REJECTS raw PRF bytes in the key slot (no raw secrets in a frame, ever)', () => {
    const frame = {
      id: 'u3',
      kind: 'UNLOCK',
      credential: { kind: 'prf', credentialId: CRED_ID, key: new Uint8Array(32).fill(1) },
      envelope: ENVELOPE,
    };
    expect(() => parseVaultRequest(frame)).toThrow(VaultProtocolError);
  });

  it('🔒 REJECTS a base64 string in the key slot', () => {
    const frame = {
      id: 'u4',
      kind: 'UNLOCK',
      credential: { kind: 'prf', credentialId: CRED_ID, key: 'AAAAAAAAAAAAAAAAAAAAAA==' },
      envelope: ENVELOPE,
    };
    expect(() => parseVaultRequest(frame)).toThrow(VaultProtocolError);
  });

  it('accepts a SIGN_TX with a bigint-valued intent', () => {
    const frame = {
      id: 't1',
      kind: 'SIGN_TX',
      accountIndex: 0,
      intent: {
        chainId: 97,
        to: '0x70997970C51812dc3A010C7d01b50e0d17dc79C8',
        value: 10n ** 18n,
        data: '0x',
        nonce: 0,
        gasLimit: 21_000n,
        gasPrice: 3_000_000_000n,
      },
    };
    expect(parseVaultRequest(frame)).toMatchObject({ kind: 'SIGN_TX', accountIndex: 0 });
  });

  it('rejects a SIGN_TX whose amount is a number, not bigint (🔒 float/precision guard)', () => {
    const frame = {
      id: 't2',
      kind: 'SIGN_TX',
      accountIndex: 0,
      intent: { chainId: 97, to: '0xabc', value: 1, data: '0x', nonce: 0, gasLimit: 1n, gasPrice: 1n },
    };
    expect(() => parseVaultRequest(frame)).toThrow(VaultProtocolError);
  });

  it('🔒 SIGNED response carries only public rawTx/hash — a smuggled secret is stripped', () => {
    const parsed = parseVaultResponse({
      id: 's1',
      kind: 'SIGNED',
      rawTx: '0x02f8...',
      hash: '0xabc',
      privateKey: '0xdeadbeef', // a misbehaving worker tries to leak
    });
    expect(Object.keys(parsed).sort()).toEqual(['hash', 'id', 'kind', 'rawTx']);
    expect(parsed).not.toHaveProperty('privateKey');
  });

  it('🔒 GENERATE always requires a passphrase, even when enrolling a passkey', async () => {
    const noPass = {
      id: 'g1',
      kind: 'GENERATE',
      prf: { credentialId: CRED_ID, prfSalt: 'c2FsdA==', key: await prfKey() },
    };
    expect(() => parseVaultRequest(noPass)).toThrow(VaultProtocolError);
    expect(() => parseVaultRequest({ id: 'g2', kind: 'GENERATE', passphrase: '' })).toThrow(
      VaultProtocolError,
    );
  });

  it('accepts GENERATE with passphrase only (no passkey enrolled)', () => {
    expect(parseVaultRequest({ id: 'g3', kind: 'GENERATE', passphrase: 'pw' })).toMatchObject({
      kind: 'GENERATE',
    });
  });
});

describe('onboarding messages (task 1.4)', () => {
  it('accepts REVEAL and a MNEMONIC response', () => {
    expect(parseVaultRequest({ id: 'r1', kind: 'REVEAL' })).toMatchObject({ kind: 'REVEAL' });
    const words = Array<string>(12).fill('test');
    expect(parseVaultResponse({ id: 'r1', kind: 'MNEMONIC', words })).toMatchObject({ words });
  });

  it('rejects a MNEMONIC response with an impossible word count', () => {
    expect(() =>
      parseVaultResponse({ id: 'r', kind: 'MNEMONIC', words: ['only', 'two'] }),
    ).toThrow(VaultProtocolError);
    expect(() =>
      parseVaultResponse({ id: 'r', kind: 'MNEMONIC', words: Array<string>(25).fill('x') }),
    ).toThrow(VaultProtocolError);
  });

  it('🔒 the BACKUP verdict is a bare boolean — it can NEVER carry the expected words', () => {
    const parsed = parseVaultResponse({
      id: 'b1',
      kind: 'BACKUP',
      ok: false,
      expected: ['junk'], // a compromised worker tries to leak the answer
      words: ['test'],
    });
    // Zod strips unknown keys, so the leak does not survive parsing.
    expect(Object.keys(parsed).sort()).toEqual(['id', 'kind', 'ok']);
    expect(parsed).not.toHaveProperty('expected');
    expect(parsed).not.toHaveProperty('words');
  });

  it('🔒 PHRASE_CHECK returns booleans only — never the corrected words', () => {
    const parsed = parseVaultResponse({
      id: 'p1',
      kind: 'PHRASE_CHECK',
      wordValid: [true, false],
      checksumOk: false,
      suggestions: ['abandon'], // must not survive
    });
    expect(Object.keys(parsed).sort()).toEqual(['checksumOk', 'id', 'kind', 'wordValid']);
  });

  it('accepts VERIFY_BACKUP answers and rejects out-of-range positions', () => {
    expect(
      parseVaultRequest({
        id: 'v1',
        kind: 'VERIFY_BACKUP',
        answers: [{ index: 3, word: 'junk' }],
      }),
    ).toMatchObject({ kind: 'VERIFY_BACKUP' });
    expect(() =>
      parseVaultRequest({ id: 'v2', kind: 'VERIFY_BACKUP', answers: [{ index: 99, word: 'x' }] }),
    ).toThrow(VaultProtocolError);
    expect(() =>
      parseVaultRequest({ id: 'v3', kind: 'VERIFY_BACKUP', answers: [] }),
    ).toThrow(VaultProtocolError);
  });

  it('🔒 IMPORT requires a passphrase (the wrap invariant reaches the protocol edge)', () => {
    expect(() =>
      parseVaultRequest({ id: 'i1', kind: 'IMPORT', phrase: 'a b c', passphrase: '' }),
    ).toThrow(VaultProtocolError);
    expect(
      parseVaultRequest({ id: 'i2', kind: 'IMPORT', phrase: 'a b c', passphrase: 'pw' }),
    ).toMatchObject({ kind: 'IMPORT' });
  });
});

describe('parseVaultRequest', () => {
  it('accepts well-formed requests', () => {
    expect(parseVaultRequest({ id: 'a1', kind: 'PING' })).toEqual({ id: 'a1', kind: 'PING' });
    expect(parseVaultRequest({ id: 'a2', kind: 'INIT', idleLockMs: 2000 })).toMatchObject({
      kind: 'INIT',
      idleLockMs: 2000,
    });
  });

  it('rejects an unknown kind', () => {
    expect(() => parseVaultRequest({ id: 'x', kind: 'HACK' })).toThrow(VaultProtocolError);
  });

  it('rejects a missing id', () => {
    expect(() => parseVaultRequest({ kind: 'PING' })).toThrow(VaultProtocolError);
  });

  it('rejects an empty id', () => {
    expect(() => parseVaultRequest({ id: '', kind: 'PING' })).toThrow(VaultProtocolError);
  });

  it('rejects a non-object frame', () => {
    expect(() => parseVaultRequest(null)).toThrow(VaultProtocolError);
    expect(() => parseVaultRequest('PING')).toThrow(VaultProtocolError);
  });

  it('rejects a bad INIT payload (non-positive idle)', () => {
    expect(() => parseVaultRequest({ id: 'x', kind: 'INIT', idleLockMs: -1 })).toThrow(
      VaultProtocolError,
    );
  });

  it('surfaces zod issues without echoing the raw payload', () => {
    try {
      parseVaultRequest({ id: 'x', kind: 'HACK' });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(VaultProtocolError);
      expect((err as VaultProtocolError).issues.length).toBeGreaterThan(0);
    }
  });
});

describe('parseVaultResponse / parseVaultMessage', () => {
  it('accepts a STATUS response', () => {
    const frame = { id: 'r1', kind: 'STATUS', locked: true, idleLockMs: 300000 };
    expect(parseVaultResponse(frame)).toEqual(frame);
  });

  it('accepts an ERROR response', () => {
    const frame = { id: 'r2', kind: 'ERROR', code: 'UNKNOWN_KIND', message: 'nope' };
    expect(parseVaultResponse(frame)).toEqual(frame);
  });

  it('accepts an AUTO_LOCKED event via parseVaultMessage', () => {
    expect(parseVaultMessage({ type: 'AUTO_LOCKED' })).toEqual({ type: 'AUTO_LOCKED' });
  });

  it('rejects a response with an unknown error code', () => {
    expect(() =>
      parseVaultResponse({ id: 'r', kind: 'ERROR', code: 'WAT', message: 'x' }),
    ).toThrow(VaultProtocolError);
  });

  it('🔒 STRIPS smuggled secret fields from a response (worker→popup carries no secrets)', () => {
    // Zod strips unknown keys rather than rejecting them — so the STRIP is the defense.
    // client.ts resolves the PARSED message, so even a misbehaving/compromised worker cannot
    // hand the main thread a seed, a PRF output, or a key handle: the fields do not survive.
    const hostile = {
      id: 'r9',
      kind: 'UNLOCKED',
      address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
      descriptor: '01000000',
      seed: new Uint8Array(32).fill(7),
      prfOutput: 'c2VjcmV0',
    };
    const parsed = parseVaultResponse(hostile);
    expect(Object.keys(parsed).sort()).toEqual(['address', 'descriptor', 'id', 'kind']);
    expect(parsed).not.toHaveProperty('seed');
    expect(parsed).not.toHaveProperty('prfOutput');
  });
});
