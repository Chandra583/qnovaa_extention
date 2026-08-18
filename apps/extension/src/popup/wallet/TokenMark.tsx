/**
 * Token artwork — the ONE place a mark is chosen (spec §7).
 *
 * 🔒 ADDRESS-KEYED, LOWERCASED, ALWAYS. Never symbol-keyed. `symbol()` is attacker-controlled free
 * text, so keying artwork on it hands every fake "USDT" the real token's mark the instant it is
 * pasted. Keeping the selection in a single file is the same argument that made `token-icons.ts` a
 * single seam: scattered lookups are how a symbol-keyed one eventually gets added.
 *
 * 🔒 NO REMOTE URL, EVER — not for artwork, not as a fallback, not "just for the curated ones".
 * `rules.md` §1 forbids remote resources on a surface that can hold an unlocked vault, and a
 * per-token logo fetch would tell a third party exactly which tokens this wallet holds. That is the
 * same disclosure the fiat toggle exists to prevent, and it would leak by default.
 */
import { useState, type CSSProperties, type ReactElement } from 'react';
import { tokenIconFor } from '../settings/token-icons';

/**
 * Folds the whole address into 32 bits with FNV-1a.
 *
 * 🔒 ALL 20 BYTES ARE FOLDED. An earlier draft used only the first four, which lets an attacker
 * grind a vanity contract address whose mark matches a token you trust — 2^32 is cheap. Folding
 * everything does not make grinding impossible (FNV-1a is not collision-resistant), which is
 * exactly why this is a differentiator and not a security control — see the note on {@link TokenMark}.
 */
function fnv1a(address: string): number {
  const hex = address.toLowerCase().replace(/^0x/u, '');
  let h = 0x811c9dc5;
  for (let i = 0; i + 1 < hex.length; i += 2) {
    const byte = Number.parseInt(hex.slice(i, i + 2), 16);
    h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  }
  return h;
}

/** The 15-bit half-grid and hue an address deterministically produces. */
export function identiconOf(address: string): { shape: number; hue: number } {
  const h = fnv1a(address);
  return { shape: h & 0x7fff, hue: ((h >>> 16) & 0xffff) % 360 };
}

/**
 * A generated mark: 5×5 grid mirrored on the vertical axis, so 15 independent cells.
 *
 * Shape carries 15 bits against hue's ~8.6, which is deliberate — the mark stays distinguishable
 * for a colour-blind user because the pattern, not the colour, does the work.
 */
function Identicon({ address, size }: { address: string; size: number }): ReactElement {
  const { shape, hue } = identiconOf(address);
  const cells: ReactElement[] = [];
  for (let r = 0; r < 5; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      if ((shape & (1 << (r * 3 + c))) === 0) {
        continue;
      }
      cells.push(<rect key={`${String(r)}-${String(c)}`} className="ident__on" x={c} y={r} width={1} height={1} />);
      if (c < 2) {
        // mirror columns 0 and 1 onto 4 and 3
        cells.push(<rect key={`${String(r)}-m${String(c)}`} className="ident__on" x={4 - c} y={r} width={1} height={1} />);
      }
    }
  }
  return (
    <svg
      className="ident"
      width={size}
      height={size}
      viewBox="0 0 5 5"
      // A number, not a URL. Inline `style` is unaffected by the manifest CSP, which sets
      // `script-src` and `object-src` only. Cast: custom properties are not in CSSProperties.
      style={{ '--ic-h': hue } as CSSProperties}
      aria-hidden="true"
      focusable="false"
    >
      <rect className="ident__bg" x={0} y={0} width={5} height={5} />
      {cells}
    </svg>
  );
}

/**
 * The mark for one token.
 *
 * 🔒 THIS IS A DIFFERENTIATOR, NOT A SECURITY CONTROL. It is honest in the useful direction: two
 * different contracts both claiming `USDT` render visibly differently, so a user who has seen the
 * real one notices. It is not evidence of anything, and matching artwork must never be read as
 * proof that two tokens are the same. The actual defences are the contract address, the
 * `Unverified` badge, `findSymbolCollision`, and curation — and no copy anywhere may say or imply
 * that this mark verifies a token.
 *
 * Shape is load-bearing, not decoration: bundled artwork is a CIRCLE, generated marks are ROUNDED
 * SQUARES. The shape tells the user, without a word, whether this mark means anything or is merely
 * derived from an address.
 *
 * 🔒 Accessible name is deliberately absent (`aria-hidden`). The row announces its symbol and name;
 * an identicon has nothing to announce, and saying "identicon" on every row is noise.
 */
export function TokenMark({ address, size = 28 }: { address: string; size?: number }): ReactElement {
  const bundled = tokenIconFor(address);
  // A bundled file that fails to load falls back to the generated mark — never a broken image.
  const [failed, setFailed] = useState(false);

  if (bundled !== null && !failed) {
    return (
      <img
        className="token__mark token__mark--art"
        src={bundled}
        alt=""
        aria-hidden="true"
        width={size}
        height={size}
        onError={() => {
          setFailed(true);
        }}
      />
    );
  }
  return (
    <span className="token__mark">
      <Identicon address={address} size={size} />
    </span>
  );
}
