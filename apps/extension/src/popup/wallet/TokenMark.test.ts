/**
 * Identicon derivation (spec §7.2).
 *
 * 🔒 The mark is a DIFFERENTIATOR, not a security control. These tests pin the properties that make
 * it useful — determinism, and that different contracts look different — and deliberately do not
 * pretend it proves anything about a token.
 */
import { describe, expect, it } from 'vitest';
import { identiconOf } from './TokenMark';

const USDT_BSC = '0x55d398326f99059fF775485246999027B3197955';
const USDC_BSC = '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d';
/** A spoof: same symbol as USDT, different contract. */
const SPOOF = '0x000000000000000000000000000000000000dEaD';

describe('identiconOf', () => {
  it('is deterministic — the same address always yields the same mark', () => {
    expect(identiconOf(USDT_BSC)).toEqual(identiconOf(USDT_BSC));
  });

  it('is case-insensitive, so a checksummed and a lowercased address agree', () => {
    expect(identiconOf(USDT_BSC)).toEqual(identiconOf(USDT_BSC.toLowerCase()));
    expect(identiconOf(USDT_BSC)).toEqual(identiconOf(USDT_BSC.toUpperCase()));
  });

  it('🔒 a spoof contract renders differently from the token it imitates', () => {
    // This is the whole point: two contracts both claiming "USDT" must not look alike, so a user
    // who has seen the real one notices. It is not proof of anything — see the note on TokenMark.
    expect(identiconOf(SPOOF)).not.toEqual(identiconOf(USDT_BSC));
  });

  it('different curated tokens render differently', () => {
    expect(identiconOf(USDC_BSC)).not.toEqual(identiconOf(USDT_BSC));
  });

  it('🔒 folds ALL 20 bytes — addresses sharing a long prefix still differ', () => {
    // An earlier draft hashed only the first four bytes, which lets an attacker grind a vanity
    // contract whose mark matches a token you trust; 2^32 is cheap. Two addresses identical for
    // 19 bytes must still produce different marks.
    const a = '0x1111111111111111111111111111111111111111';
    const b = '0x1111111111111111111111111111111111111112';
    expect(identiconOf(a)).not.toEqual(identiconOf(b));

    const c = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa01';
    const d = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa02';
    expect(identiconOf(c)).not.toEqual(identiconOf(d));
  });

  it('stays inside its declared ranges', () => {
    for (const addr of [USDT_BSC, USDC_BSC, SPOOF, '0x' + '0'.repeat(40), '0x' + 'f'.repeat(40)]) {
      const { shape, hue } = identiconOf(addr);
      expect(shape).toBeGreaterThanOrEqual(0);
      expect(shape).toBeLessThanOrEqual(0x7fff); // 15 cells
      expect(hue).toBeGreaterThanOrEqual(0);
      expect(hue).toBeLessThan(360);
      expect(Number.isInteger(hue)).toBe(true);
    }
  });

  it('spreads marks across the space — 200 addresses give many distinct shapes', () => {
    const shapes = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      shapes.add(identiconOf(`0x${i.toString(16).padStart(40, '0')}`).shape);
    }
    // A weak hash would collapse these; FNV-1a over 20 bytes should keep nearly all distinct.
    expect(shapes.size).toBeGreaterThan(190);
  });
});
