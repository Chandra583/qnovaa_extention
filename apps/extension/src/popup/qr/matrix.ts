/**
 * QR matrix for a wallet address (phases.md 1.5.2).
 *
 * 🔒 A silently-wrong QR sends funds into a black hole, so this is the SINGLE source of truth for
 * the encoding: the `AddressQr` component renders exactly this matrix, and the round-trip test
 * (`matrix.test.ts`) decodes exactly this matrix. If they ever diverge, the test is wrong.
 *
 * We use only `qrcode.create()` — the module matrix — never its SVG/PNG string paths. That keeps
 * `dangerouslySetInnerHTML` out of the codebase entirely (rules.md §1) and keeps qrcode's CLI
 * (`yargs`) and PNG (`pngjs`) code off the reachable graph (verified by a bundle assertion).
 *
 * The address is PUBLIC — this legitimately runs on the main thread (no worker, no key material).
 */
import QRCode from 'qrcode';

/** A checksummed EVM address: exactly 0x + 40 hex. Nothing else may be encoded. */
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export interface QrMatrix {
  /** Module count per side (a 29×29 grid for a 40-byte address at ECC level M). */
  readonly size: number;
  /** Row-major dark/light modules; `cells[y][x] === true` means a dark cell. */
  readonly cells: readonly (readonly boolean[])[];
}

/**
 * Encodes `address` into a QR module matrix.
 * 🔒 Throws on anything that is not a well-formed address — a QR can only ever carry an address,
 * never arbitrary text.
 */
export function qrMatrix(address: string): QrMatrix {
  if (!ADDRESS_RE.test(address)) {
    throw new Error('qrMatrix: refusing to encode a non-address');
  }
  // Level M (~15% recovery): comfortable for an on-screen scan without bloating the grid.
  const qr = QRCode.create(address, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const data = qr.modules.data; // flat, row-major, 1 = dark
  const cells: boolean[][] = [];
  for (let y = 0; y < size; y++) {
    const row: boolean[] = [];
    for (let x = 0; x < size; x++) {
      row.push(data[y * size + x] === 1);
    }
    cells.push(row);
  }
  return { size, cells };
}
