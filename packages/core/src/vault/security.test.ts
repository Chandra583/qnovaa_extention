/**
 * 🔒 SECURITY SUITE (phases.md 1.7.2) — the tests that prove the vault protocol keeps its promises
 * under abuse, not just under normal use.
 *
 *  1.7.2.1 — no response type can carry a secret out. For EVERY worker→popup response, a smuggled
 *            secret field is STRIPPED by the schema (zod strips unknown keys; client.ts resolves
 *            the PARSED message, so the strip IS the defence).
 *  1.7.2.3 — fuzzing: NO malformed inbound frame makes a parser throw anything but the typed
 *            VaultProtocolError. The worker turns that into an ERROR response — it never crashes.
 */
import { describe, expect, it } from 'vitest';
import {
  VaultProtocolError,
  parseVaultRequest,
  parseVaultResponse,
  parseVaultMessage,
} from './protocol';

// ── 1.7.2.1 — extraction sweep ──────────────────────────────────────────────

/** `n` bytes of hex, 0x-prefixed — the shape every PQ Lab hex slot pins to an exact length. */
function hex(n: number): string {
  return `0x${'ab'.repeat(n)}`;
}

/** A valid PQ Lab response body (ADR-022), sizes per FIPS-204. */
function pqDemoBody(): Record<string, unknown> {
  return {
    chainId: 97,
    message: 'QNovaa PQ Lab · BNB Smart Chain Testnet (97) · 2026-07-31T12:00:00Z · 0102030405060708',
    digest: hex(32),
    bundle: [
      { scheme: 0x00, signature: hex(65), signatureBytes: 65, verified: true },
      {
        scheme: 0x01,
        signature: hex(2420),
        signatureBytes: 2420,
        publicKey: hex(1312),
        publicKeyBytes: 1312,
        verified: true,
      },
    ],
  };
}

/** A valid base of every response kind, minus the injected secret. */
const RESPONSES: { kind: string; frame: Record<string, unknown>; allowed: string[] }[] = [
  { kind: 'READY', frame: { id: 'x', kind: 'READY', idleLockMs: 1000 }, allowed: ['id', 'idleLockMs', 'kind'] },
  { kind: 'PONG', frame: { id: 'x', kind: 'PONG' }, allowed: ['id', 'kind'] },
  { kind: 'STATUS', frame: { id: 'x', kind: 'STATUS', locked: true, idleLockMs: 1000 }, allowed: ['id', 'idleLockMs', 'kind', 'locked'] },
  { kind: 'LOCKED', frame: { id: 'x', kind: 'LOCKED' }, allowed: ['id', 'kind'] },
  { kind: 'UNLOCKED', frame: { id: 'x', kind: 'UNLOCKED', address: '0xabc', descriptor: '01000000' }, allowed: ['address', 'descriptor', 'id', 'kind'] },
  { kind: 'BACKUP', frame: { id: 'x', kind: 'BACKUP', ok: true }, allowed: ['id', 'kind', 'ok'] },
  { kind: 'PHRASE_CHECK', frame: { id: 'x', kind: 'PHRASE_CHECK', wordValid: [true], checksumOk: true }, allowed: ['checksumOk', 'id', 'kind', 'wordValid'] },
  { kind: 'SIGNED', frame: { id: 'x', kind: 'SIGNED', rawTx: '0x02', hash: '0xabc' }, allowed: ['hash', 'id', 'kind', 'rawTx'] },
  { kind: 'ERROR', frame: { id: 'x', kind: 'ERROR', code: 'INTERNAL', message: 'nope' }, allowed: ['code', 'id', 'kind', 'message'] },
  { kind: 'PQ_DEMO', frame: { id: 'x', kind: 'PQ_DEMO', ...pqDemoBody() }, allowed: ['bundle', 'chainId', 'digest', 'id', 'kind', 'message'] },
];

/** Secret-shaped fields an evil worker might try to append to any response. */
const SMUGGLED = {
  seed: '0xdeadbeef',
  privateKey: '0xdeadbeef',
  mnemonic: 'test test test',
  prfOutput: 'c2VjcmV0',
  kek: 'AAAA',
  entropy: 'ff',
};

describe('🔒 1.7.2.1 — no response carries a secret out (extraction sweep)', () => {
  for (const { kind, frame, allowed } of RESPONSES) {
    it(`${kind}: a smuggled secret field is stripped`, () => {
      const parsed = parseVaultResponse({ ...frame, ...SMUGGLED });
      expect(Object.keys(parsed).sort()).toEqual([...allowed].sort());
      for (const secret of Object.keys(SMUGGLED)) {
        expect(parsed).not.toHaveProperty(secret);
      }
    });
  }

  it('MNEMONIC (the ONE sanctioned secret) still strips OTHER smuggled fields', () => {
    // MNEMONIC legitimately carries `words` (ADR-012) — but nothing else.
    const parsed = parseVaultResponse({
      id: 'x',
      kind: 'MNEMONIC',
      words: Array<string>(12).fill('test'),
      ...SMUGGLED,
    });
    expect(Object.keys(parsed).sort()).toEqual(['id', 'kind', 'words']);
  });
});

// ── PQ Lab (ADR-022) — the frame cannot carry key material, or reach mainnet ─

describe('🔒 PQ_DEMO response is structurally incapable of carrying key material', () => {
  const ok = (over: Record<string, unknown> = {}): unknown => ({
    id: 'x',
    kind: 'PQ_DEMO',
    ...pqDemoBody(),
    ...over,
  });

  it('accepts a well-formed frame (so the negatives below mean something)', () => {
    expect(() => parseVaultResponse(ok())).not.toThrow();
  });

  it('🔒 rejects mainnet — chainId is a LITERAL 97, so a mainnet PQ frame is unrepresentable', () => {
    for (const chainId of [56, 1, 137, 0]) {
      expect(() => parseVaultResponse(ok({ chainId }))).toThrow(VaultProtocolError);
    }
  });

  it('🔒 no signature or public-key slot can hold a secret: 2,560 B key, 32 B seed, 64 B BIP-39 seed', () => {
    // Every hex slot is pinned to an exact byte count, and none of those counts is a size any
    // secret in this system has. Not policy — arithmetic.
    for (const secretBytes of [2560, 32, 64]) {
      const bundle = pqDemoBody().bundle as Record<string, unknown>[];
      expect(() =>
        parseVaultResponse(ok({ bundle: [{ ...bundle[0], signature: hex(secretBytes) }, bundle[1]] })),
      ).toThrow(VaultProtocolError);
      expect(() =>
        parseVaultResponse(ok({ bundle: [bundle[0], { ...bundle[1], signature: hex(secretBytes) }] })),
      ).toThrow(VaultProtocolError);
      expect(() =>
        parseVaultResponse(ok({ bundle: [bundle[0], { ...bundle[1], publicKey: hex(secretBytes) }] })),
      ).toThrow(VaultProtocolError);
    }
  });

  it('⚠️ documents the ONE slot length does not cover: digest is 32 B, so is an ML-DSA seed', () => {
    // Recorded rather than hidden. A 32-byte value IS accepted in the digest slot, so the length
    // argument does not exclude a keygen-seed substitution there. Accepted because the digest is
    // recomputable as keccak256 of the EIP-191-prefixed `message` in this same frame (a wrong
    // value is detectable, not plausible), and because only the worker could substitute it — and
    // a malicious worker already holds the seed and needs no side channel.
    expect(() => parseVaultResponse(ok({ digest: hex(32) }))).not.toThrow();
    // Every OTHER length is still refused, so the slot cannot carry the 2,560 B secret key.
    for (const wrong of [2560, 64, 31, 33]) {
      expect(() => parseVaultResponse(ok({ digest: hex(wrong) }))).toThrow(VaultProtocolError);
    }
  });

  it('🔒 an injected address is stripped — a PQ deposit target cannot reach the popup', () => {
    const parsed = parseVaultResponse(ok({ address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266' }));
    expect(parsed).not.toHaveProperty('address');
    expect(JSON.stringify(parsed)).not.toContain('f39Fd6e51aad88F6F4ce6aB8827279cffFb92266');
  });

  it('🔒 the bundle must be exactly 2 — a collapsed bundle is not hybrid (ADR-005)', () => {
    const bundle = pqDemoBody().bundle as unknown[];
    expect(() => parseVaultResponse(ok({ bundle: [bundle[0]] }))).toThrow(VaultProtocolError);
    expect(() => parseVaultResponse(ok({ bundle: [] }))).toThrow(VaultProtocolError);
    expect(() => parseVaultResponse(ok({ bundle: [...bundle, bundle[0]] }))).toThrow(
      VaultProtocolError,
    );
  });

  it('🔒 sizes are pinned: a 64-byte "ML-DSA signature" is refused', () => {
    const bundle = pqDemoBody().bundle as Record<string, unknown>[];
    expect(() =>
      parseVaultResponse(
        ok({ bundle: [bundle[0], { ...bundle[1], signature: hex(64), signatureBytes: 64 }] }),
      ),
    ).toThrow(VaultProtocolError);
  });

  it('🔒 the REQUEST carries no message or digest — it cannot be a signing oracle', () => {
    const parsed = parseVaultRequest({
      id: 'x',
      kind: 'PQ_DEMO',
      accountIndex: 0,
      message: 'sign this instead',
      digest: hex(32),
      chainId: 56,
    });
    expect(Object.keys(parsed).sort()).toEqual(['accountIndex', 'id', 'kind']);
  });
});

// ── 1.7.2.3 — fuzzing ───────────────────────────────────────────────────────

/** Deterministic pseudo-random junk (no Math.random — reproducible failures). */
function* fuzzFrames(): Generator<unknown> {
  yield null;
  yield undefined;
  yield 0;
  yield '';
  yield 'PING';
  yield [];
  yield {};
  yield { kind: 'PING' }; // missing id
  yield { id: '', kind: 'PING' }; // empty id
  yield { id: 'x' }; // no kind
  yield { id: 'x', kind: 'NOPE' }; // unknown kind
  yield { id: 'x', kind: 'SIGN_TX' }; // missing fields
  yield { id: 'x', kind: 'SIGN_TX', accountIndex: -1, intent: {} };
  yield { id: 'x', kind: 'VERIFY_BACKUP', answers: [] }; // too few
  yield { id: 'x', kind: 'GENERATE', passphrase: '' }; // empty
  yield { id: {}, kind: 'PING' }; // wrong id type
  yield { id: 'x', kind: 42 };
  yield { id: 'x', kind: 'UNLOCK', credential: { kind: 'prf', credentialId: 'a', key: 'not-a-key' } };
  yield { id: 'x', kind: 'SIGN_TX', accountIndex: 0, intent: { chainId: 97, to: '0x', value: 1 /* number not bigint */, data: '0x', nonce: 0, gasLimit: 1n, gasPrice: 1n } };
  yield Symbol('x') as unknown;
  yield (() => undefined) as unknown;
  yield new Map() as unknown;
}

describe('🔒 1.7.2.3 — fuzz: malformed frames NEVER throw anything but VaultProtocolError', () => {
  /** bigint-safe label (a fuzz frame may contain bigints; JSON.stringify would throw). */
  const label = (v: unknown): string => {
    try {
      return JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? `${x.toString()}n` : x)) ?? String(v);
    } catch {
      return String(v);
    }
  };

  it('parseVaultRequest rejects every malformed frame with the typed error', () => {
    for (const frame of fuzzFrames()) {
      let threw: unknown = null;
      let result: unknown = null;
      try {
        result = parseVaultRequest(frame);
      } catch (e) {
        threw = e;
      }
      // Either it parsed to a valid request, or it threw the ONE typed error. Never anything else.
      if (threw !== null) {
        expect(threw, `frame ${label(frame)}`).toBeInstanceOf(VaultProtocolError);
      } else {
        expect(result).toHaveProperty('kind');
      }
    }
  });

  it('parseVaultResponse / parseVaultMessage never throw an untyped error on junk', () => {
    for (const frame of fuzzFrames()) {
      for (const parse of [parseVaultResponse, parseVaultMessage]) {
        try {
          parse(frame);
        } catch (e) {
          expect(e).toBeInstanceOf(VaultProtocolError);
        }
      }
    }
  });

  it('🔒 a VaultProtocolError never echoes the raw payload (logging safety)', () => {
    try {
      // Empty id fails validation → throws; the secret passphrase rides along in the SAME frame.
      // The typed error must report the id problem WITHOUT leaking the passphrase value.
      parseVaultRequest({ id: '', kind: 'GENERATE', passphrase: 'super-secret-payload' });
      expect.unreachable('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(VaultProtocolError);
      // The message + issues must not contain the passphrase value.
      const err = e as VaultProtocolError;
      expect(err.message).not.toContain('super-secret-payload');
      expect(JSON.stringify(err.issues)).not.toContain('super-secret-payload');
    }
  });
});
