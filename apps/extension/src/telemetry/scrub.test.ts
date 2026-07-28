/**
 * Error-report scrubbing (phases.md 1.8.2).
 *
 * 🔒 Every test here is a negative one. This module has exactly one job — make sure a thing does
 * NOT appear on the wire — so a passing suite means "we could not find the secret in the output",
 * and that is the only assertion shape that means anything at this seam.
 */
import { describe, expect, it } from 'vitest';
import { scrub, scrubError } from './scrub';

/** The well-known hardhat account 0 — public, and the same address `e2e/helpers.ts` uses. */
const ADDRESS = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const TX_HASH = '0xabc0000000000000000000000000000000000000000000000000000000000abc';
/** 🔒 Obviously-synthetic: 64 hex characters, the shape of a seed or a raw private key, no 0x. */
const BARE_SEED = 'deadbeef'.repeat(8);

describe('scrub', () => {
  it('🔒 removes an address', () => {
    expect(scrub(`failed to send to ${ADDRESS}`)).not.toContain(ADDRESS);
  });

  it('🔒 removes a tx hash', () => {
    expect(scrub(`receipt ${TX_HASH} reverted`)).not.toContain(TX_HASH);
  });

  it('🔒 removes a BARE 64-char hex run — a seed carries no 0x prefix', () => {
    // The regression this exists for: a scrubber that only matched /0x…/ ships seeds verbatim.
    const out = scrub(`entropy=${BARE_SEED}`);
    expect(out).not.toContain(BARE_SEED);
    expect(out).toContain('[redacted]');
  });

  it('🔒 removes EVERY 0x run in one string, not just the first', () => {
    const out = scrub(`from ${ADDRESS} in ${TX_HASH}`);
    expect(out).not.toContain(ADDRESS);
    expect(out).not.toContain(TX_HASH);
  });

  it('🔒 is case-insensitive — EIP-55 checksummed addresses are mixed-case', () => {
    expect(scrub(ADDRESS.toUpperCase().replace('0X', '0x'))).not.toMatch(/[0-9a-fA-F]{40}/);
  });

  it('keeps ordinary prose readable — a scrubbed report must still be worth reading', () => {
    expect(scrub('Insufficient funds for gas')).toBe('Insufficient funds for gas');
  });
});

describe('scrubError', () => {
  it('🔒 scrubs message AND stack — a stack frame can carry an address as an argument', () => {
    const err = new Error(`send failed for ${ADDRESS}`);
    err.stack = `Error: send failed for ${ADDRESS}\n    at sign (${TX_HASH})`;

    const out = scrubError(err);
    expect(out.value).not.toContain(ADDRESS);
    expect(out.stack).not.toContain(ADDRESS);
    expect(out.stack).not.toContain(TX_HASH);
    expect(out.type).toBe('Error');
  });

  it('🔒 a non-Error throw is reduced to its typeof — NEVER serialised', () => {
    // The leak this prevents: JSON.stringify on a rejected fetch walks the whole object graph and
    // ships whatever a library hung off it. We record the shape and discard the contents.
    const hostile = { seed: BARE_SEED, mnemonic: 'test test test', token: 'bearer-abc' };
    const out = scrubError(hostile);

    expect(out.value).not.toContain(BARE_SEED);
    expect(out.value).not.toContain('bearer-abc');
    expect(out.value).not.toContain('mnemonic');
    expect(out.type).toBe('NonError');
    expect(out.stack).toBe('');
  });

  it('handles a stackless error without throwing', () => {
    const err = new Error('boom');
    delete err.stack;
    expect(scrubError(err).stack).toBe('');
  });
});
