/** Zeroization helper — overwrites secret buffers in place. */
import { describe, expect, it } from 'vitest';
import { zeroize, zeroizeAll } from './zeroize';

describe('zeroize', () => {
  it('overwrites every byte with zero', () => {
    const buf = new Uint8Array([1, 2, 3, 255]);
    zeroize(buf);
    expect([...buf]).toEqual([0, 0, 0, 0]);
  });

  it('zeroizes multiple buffers and tolerates nullish slots', () => {
    const a = new Uint8Array([9, 9]);
    const b = new Uint8Array([7]);
    zeroizeAll(a, null, b, undefined);
    expect([...a]).toEqual([0, 0]);
    expect([...b]).toEqual([0]);
  });
});
