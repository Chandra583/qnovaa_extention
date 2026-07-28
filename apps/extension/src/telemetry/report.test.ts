/**
 * Sentry reporter: DSN parsing + envelope shape (phases.md 1.8.2).
 *
 * 🔒 The load-bearing test is `buildEnvelope` against an error stuffed with an address, a tx hash,
 * and a bare seed: it asserts against the FINAL WIRE STRING, after serialisation. Testing `scrub()`
 * alone would not catch a future field added to the event that forwards the raw error — this does.
 */
import { describe, expect, it } from 'vitest';
import { buildEnvelope, parseDsn } from './report';

const ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const TX_HASH = '0xabc0000000000000000000000000000000000000000000000000000000000abc';
const BARE_SEED = 'deadbeef'.repeat(8);
const SENT_AT = '2026-07-28T00:00:00.000Z';

describe('parseDsn', () => {
  it('parses a well-formed DSN into an envelope endpoint', () => {
    expect(parseDsn('https://abc123@o12345.ingest.sentry.io/7654321')).toEqual({
      ingestUrl: 'https://o12345.ingest.sentry.io/api/7654321/envelope/',
      publicKey: 'abc123',
    });
  });

  it('is undefined when unset — the default, and how every local build and CI run behaves', () => {
    expect(parseDsn(undefined)).toBeUndefined();
    expect(parseDsn('')).toBeUndefined();
    expect(parseDsn('   ')).toBeUndefined();
  });

  it('🔒 rejects a non-https DSN — crash reports must never cross the wire in the clear', () => {
    expect(parseDsn('http://abc123@o1.ingest.sentry.io/7')).toBeUndefined();
  });

  it('degrades to undefined on malformed input rather than throwing in the popup entry path', () => {
    // An error reporter that can itself crash the wallet is worse than having none.
    for (const bad of ['not a url', 'https://o1.ingest.sentry.io/7', 'https://abc@host/', 'https://abc@host/1/2']) {
      expect(parseDsn(bad), `${bad} parsed`).toBeUndefined();
    }
  });
});

describe('buildEnvelope', () => {
  it('🔒 THE GATE: no address, tx hash, or seed survives into the wire payload', () => {
    const err = new Error(`send to ${ADDRESS} failed`);
    err.stack = `Error: send to ${ADDRESS} failed\n    at sign (${TX_HASH})\n    at seed=${BARE_SEED}`;

    const wire = buildEnvelope(err, '0.1.0', SENT_AT);

    expect(wire).not.toContain(ADDRESS);
    expect(wire).not.toContain(TX_HASH);
    expect(wire).not.toContain(BARE_SEED);
    // …and it is still a useful report, not an empty husk.
    expect(wire).toContain('Error');
    expect(wire).toContain('0.1.0');
  });

  it('🔒 a hostile non-Error throw does not leak its properties onto the wire', () => {
    const wire = buildEnvelope({ mnemonic: 'abandon abandon about', apiKey: 'sk-live-xyz' }, '0.1.0', SENT_AT);
    expect(wire).not.toContain('abandon');
    expect(wire).not.toContain('sk-live-xyz');
    expect(wire).toContain('NonError');
  });

  it('🔒 carries NO session replay, breadcrumbs, or user identity — errors only (FR-5.2)', () => {
    // Asserted on the event's KEY SET, not a substring sweep of the wire: a stack frame legitimately
    // contains "/Users/…", and a naive `not.toContain("user")` would fail on the path while proving
    // nothing. The closed key set is the real guarantee — a new field cannot appear unnoticed.
    const lines = buildEnvelope(new Error('boom'), '0.1.0', SENT_AT).trim().split('\n');
    const event = JSON.parse(lines[2] ?? '{}') as Record<string, unknown>;

    expect(Object.keys(event).sort()).toEqual([
      'event_id',
      'exception',
      'extra',
      'level',
      'platform',
      'release',
      'timestamp',
    ]);
    for (const forbidden of ['user', 'breadcrumbs', 'replay', 'contexts', 'tags', 'request', 'server_name']) {
      expect(event, `event carries "${forbidden}"`).not.toHaveProperty(forbidden);
    }
  });

  it('emits a 3-line envelope whose headers share one 32-hex event_id', () => {
    const lines = buildEnvelope(new Error('boom'), '0.1.0', SENT_AT).trim().split('\n');
    expect(lines).toHaveLength(3);

    const header = JSON.parse(lines[0] ?? '{}') as { event_id: string };
    const event = JSON.parse(lines[2] ?? '{}') as { event_id: string; level: string };
    expect(header.event_id).toMatch(/^[0-9a-f]{32}$/);
    expect(event.event_id).toBe(header.event_id);
    expect(event.level).toBe('error');
  });

  it('generates a fresh event_id per call (🔒 crypto.getRandomValues, never Math.random)', () => {
    const idOf = (): string =>
      (JSON.parse(buildEnvelope(new Error('x'), '0.1.0', SENT_AT).split('\n')[0] ?? '{}') as { event_id: string })
        .event_id;
    expect(idOf()).not.toBe(idOf());
  });
});
