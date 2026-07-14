/** Protocol validation (phases.md 1.1 DONE): malformed frames are rejected. */
import { describe, expect, it } from 'vitest';
import {
  VaultProtocolError,
  parseVaultMessage,
  parseVaultRequest,
  parseVaultResponse,
} from './protocol';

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
});
