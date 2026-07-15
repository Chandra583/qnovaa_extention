/**
 * QR round-trip (phases.md 1.5.2).
 *
 * 🔒 THE test that matters: a silently-wrong QR sends funds nowhere. We encode an address to the
 * exact matrix the UI renders, rasterise it the way a camera would see it, decode it with an
 * INDEPENDENT library (jsqr), and assert we got the same address back. Hermetic — no browser,
 * no canvas.
 */
import { describe, expect, it } from 'vitest';
import jsQR from 'jsqr';
import { qrMatrix } from './matrix';

// Well-known test vector (rules.md: never a real-looking fresh address).
const ADDR = '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266';
const ADDR_1 = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';

/** Rasterises a matrix into RGBA pixels the way jsqr expects (dark = black, light = white). */
function rasterise(cells: readonly (readonly boolean[])[], size: number, scale = 4): ImageDataLike {
  const quiet = 4;
  const dim = (size + quiet * 2) * scale;
  const rgba = new Uint8ClampedArray(dim * dim * 4).fill(255); // white, opaque
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!cells[y]?.[x]) {
        continue;
      }
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) {
          const px = (((y + quiet) * scale + dy) * dim + ((x + quiet) * scale + dx)) * 4;
          rgba[px] = rgba[px + 1] = rgba[px + 2] = 0; // black module
        }
      }
    }
  }
  return { data: rgba, width: dim, height: dim };
}

interface ImageDataLike {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

function decode(address: string): string | null {
  const { size, cells } = qrMatrix(address);
  const img = rasterise(cells, size);
  return jsQR(img.data, img.width, img.height)?.data ?? null;
}

describe('QR address round-trip', () => {
  it('🔒 decode(encode(address)) === address', () => {
    expect(decode(ADDR)).toBe(ADDR);
  });

  it('round-trips a second, different address (not hard-coded to one vector)', () => {
    expect(decode(ADDR_1)).toBe(ADDR_1);
  });

  it('produces a stable, square matrix', () => {
    const { size, cells } = qrMatrix(ADDR);
    expect(size).toBeGreaterThan(0);
    expect(cells).toHaveLength(size);
    expect(cells.every((row) => row.length === size)).toBe(true);
  });

  it('🔒 refuses to encode anything that is not an address', () => {
    expect(() => qrMatrix('not an address')).toThrow();
    expect(() => qrMatrix('0x1234')).toThrow(); // too short
    expect(() => qrMatrix('')).toThrow();
    // 🔒 a mnemonic must never be QR-encoded — this guards that at the type boundary too
    expect(() => qrMatrix('test test test test test test test test test test test junk')).toThrow();
  });
});
