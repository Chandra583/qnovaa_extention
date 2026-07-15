/**
 * Renders a wallet address as a QR code — as React `<rect>` elements, NOT innerHTML.
 *
 * 🔒 rules.md §1 forbids `dangerouslySetInnerHTML`. We never use qrcode's SVG string path; we read
 * the module matrix (`qrMatrix`) and emit the grid from React, so React owns every node and there
 * is no exception to carve. Dark cells use `currentColor`, so the QR inverts cleanly between the
 * light and dark themes with no extra code.
 */
import { useMemo, type ReactElement } from 'react';
import { qrMatrix } from './matrix';

interface Props {
  readonly address: string;
  /** Rendered pixel size of the whole code. */
  readonly size?: number;
}

export function AddressQr({ address, size = 200 }: Props): ReactElement {
  const { size: n, cells } = useMemo(() => qrMatrix(address), [address]);

  // A 2-module quiet zone all round — QR scanners need the margin to lock on.
  const quiet = 2;
  const dim = n + quiet * 2;

  const rects: ReactElement[] = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (cells[y]?.[x]) {
        rects.push(
          <rect key={`${String(x)}-${String(y)}`} x={x + quiet} y={y + quiet} width={1} height={1} />,
        );
      }
    }
  }

  return (
    <svg
      className="qr"
      viewBox={`0 0 ${String(dim)} ${String(dim)}`}
      width={size}
      height={size}
      role="img"
      aria-label="Wallet address QR code"
      shapeRendering="crispEdges"
    >
      {/* light background is the card; dark modules follow the theme text colour */}
      <g fill="currentColor">{rects}</g>
    </svg>
  );
}
