/**
 * Popup design-system primitives.
 *
 * 🔒 No UI library, no icon font, no webfont (rules.md §1 — no third-party code on a surface that
 * can hold an unlocked vault). The brand mark below is an inline SVG for exactly that reason.
 *
 * Screens compose these; screens do not write styles. See styles.css for the tokens and for why
 * addresses and recovery words are monospace (a misread character here costs money).
 */
import type {
  ButtonHTMLAttributes,
  CSSProperties,
  InputHTMLAttributes,
  ReactElement,
  ReactNode,
} from 'react';

/* ── brand ──────────────────────────────────────────────────────────────── */

/**
 * The QNovaa mark: the hexagon-Q.
 *
 * This is the real delivered brand mark, and THIS FILE IS NOW ITS VECTOR MASTER — the art arrived
 * as PNG only and the source PDF is gone. brand/source/ holds the rasters; everything else
 * (toolbar icons, store tiles) is rendered from them by scripts/brand-assets.mjs. Any future
 * large-format use should come from the geometry here, not from tracing a raster back in.
 *
 * Authored, not traced. Verified against the delivered raster at matched scale: 96.96% pixel
 * agreement, IoU 0.914, ink area 95.2% of source, and the wall weight at mid-height is an exact
 * match (11.4% of mark width, both). The 4.8% ink difference is three deliberate regularisations
 * — see below.
 *
 * Every number derives from six parameters, in viewBox units:
 *   R = 11.2 (circumradius)  centre = (10.7, 12)  w = 2.5 (wall)
 *   r = 0.8  (corner radius) T = 2.8 (Q-bar)      g = 2.5 (counter — deliberately equal to w)
 *
 * REGULAR pointy-top hexagon; half-width hw = R·√3/2 = 9.6995, so:
 *   apexes        (10.700,  0.800) (10.700, 23.200)     [cy ∓ R]
 *   side vertices (20.400,  6.400) (20.400, 17.600)     [cx + hw, cy ∓ R/2]
 *                 ( 1.000,  6.400) ( 1.000, 17.600)
 * Slant run/rise = 9.6995/5.6 = 1.7321 = tan 60°, side length = 11.200 = R. The counter is the
 * same hexagon with the inradius reduced by w (9.6995 − 2.5 = 7.1995): inner walls at x = 3.500
 * and 17.900, inner apexes at y = 3.687 and 20.313. Corner rounding r = 0.8 on every vertex,
 * inner and outer alike; half-angle 60° gives tangent offsets (±0.400, ±0.231) along a slant and
 * (0, ±0.462) along a wall, which is where every decimal below comes from.
 *
 * FILL, NOT STROKE — three reasons, each measured off the source raster and each sufficient:
 *   1. inner and outer corner radii are EQUAL (~6.9px and ~7.1px of 191). No strokeLinejoin can
 *      do that: round gives outer = r + w/2 and inner = r − w/2.
 *   2. the ring's two ends are 45° chamfers, and no strokeLinecap produces a chamfer.
 *   3. the Q-bar's ends are HORIZONTAL cuts — the source's first bar scanline is already at full
 *      width, whereas a butt cap on a 46° bar ramps up over ~19 scanlines.
 *
 * The three regularisations (why this is not a 1:1 trace): the source's bar sits ~1.7° off 45°
 * while both of its chamfers are exact 45°, which leaves its counters unequal (22.6px above,
 * 19.8px below, against a 22px wall). Here the bar is exactly 45° and both counters are exactly
 * one wall-weight. The source's apexes are also very slightly squashed (0.6% off regular).
 *
 * The ring is ONE simple closed polygon — outer edge counter-clockwise from chamfer A round to
 * chamfer B, then back along the inner edge, with Z drawing chamfer A. It is not an even-odd
 * donut, so the counter cannot be accidentally filled in by a future winding mistake and there is
 * no fillRule to forget. The Q-bar is a second, disjoint subpath in the same d. Z is load-bearing.
 *
 * Ink extent, verified by flattening every arc: x 1.0000–23.0000, y 0.9247–23.0753. Margins
 * 1.00/1.00/0.92/0.92 — the apexes get less air than the walls on purpose, because a 120° point
 * reads lighter than a flat.
 *
 * 🔒 Inline SVG, one <path>, no <defs>, no id, no icon font, no webfont, no image file, no
 * third-party asset (rules.md §1 — this surface can hold an unlocked vault). Colour comes from
 * CSS via currentColor: .mark { color: var(--brand) }. Dropping the old gradient also deleted a
 * latent duplicate-id bug — the previous mark hardcoded id="qn-grad", which was safe only because
 * routing happens to mount one Mark at a time.
 *
 * Do NOT hand-minify into relative/V/H form: the audit trail against the vertex tables is the point.
 */
export function Mark({ size = 24 }: { size?: number | undefined }): ReactElement {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M20.4 16.864L20.4 6.862A0.8 0.8 0 0 0 20 6.169L11.1 1.031A0.8 0.8 0 0 0 10.3 1.031L1.4 6.169A0.8 0.8 0 0 0 1 6.862L1 17.138A0.8 0.8 0 0 0 1.4 17.831L10.3 22.969A0.8 0.8 0 0 0 11.1 22.969L13.873 21.368L12.043 19.538L11.1 20.083A0.8 0.8 0 0 1 10.3 20.083L3.9 16.388A0.8 0.8 0 0 1 3.5 15.695L3.5 8.305A0.8 0.8 0 0 1 3.9 7.612L10.3 3.917A0.8 0.8 0 0 1 11.1 3.917L17.5 7.612A0.8 0.8 0 0 1 17.9 8.305L17.9 14.364ZM13.7 13.7L23 23L19.04 23L9.74 13.7Z"
      />
    </svg>
  );
}

// `meta` is a ReactNode, not a string, so the Home header can pass the network pill into this
// existing right-aligned slot rather than growing a new element. Callers passing a string
// (App.tsx's welcome passes `v${version}`) are unaffected.
export function Brand({ meta }: { meta?: ReactNode | undefined }): ReactElement {
  return (
    <header className="brand">
      <Mark size={22} />
      <h1 className="brand__name">QNovaa</h1>
      {meta !== undefined && <span className="brand__meta">{meta}</span>}
    </header>
  );
}

/* ── layout ─────────────────────────────────────────────────────────────── */

/** Says what the product IS, above the line that says why you'd care. */
export function Eyebrow({ children }: { children: ReactNode }): ReactElement {
  return <span className="eyebrow">{children}</span>;
}

export function Screen({
  title,
  subtitle,
  eyebrow,
  meta,
  center = false,
  children,
  footer,
}: {
  title?: string | undefined;
  subtitle?: string | undefined;
  eyebrow?: string | undefined;
  meta?: ReactNode | undefined;
  /** Centres the body. Used for the popup welcome — one message, one action, nothing competing. */
  center?: boolean | undefined;
  children: ReactNode;
  footer?: ReactNode | undefined;
}): ReactElement {
  return (
    <main className={center ? 'screen screen--center' : 'screen'}>
      <Brand meta={meta} />
      <div className="screen__body">
        {eyebrow !== undefined && <Eyebrow>{eyebrow}</Eyebrow>}
        {title !== undefined && <h2 className="title">{title}</h2>}
        {subtitle !== undefined && <p className="subtitle">{subtitle}</p>}
        {children}
      </div>
      {footer !== undefined && <div className="screen__foot">{footer}</div>}
    </main>
  );
}

export function Card({ children }: { children: ReactNode }): ReactElement {
  return <div className="card">{children}</div>;
}

/** A labelled divider — "or". */
export function Or({ label = 'or' }: { label?: string | undefined }): ReactElement {
  return <div className="or">{label}</div>;
}

/* ── controls ───────────────────────────────────────────────────────────── */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly variant?: Variant | undefined;
  readonly auto?: boolean | undefined;
}

export function Button({
  variant = 'primary',
  auto = false,
  className,
  type = 'button',
  ...rest
}: ButtonProps): ReactElement {
  const classes = ['btn', `btn--${variant}`, auto ? 'btn--auto' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  return <button type={type} className={classes} {...rest} />;
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  readonly label?: string | undefined;
  readonly invalid?: boolean | undefined;
}

export function Field({ label, invalid = false, id, className, ...rest }: FieldProps): ReactElement {
  const classes = ['input', invalid ? 'input--invalid' : '', className ?? '']
    .filter(Boolean)
    .join(' ');
  return (
    <div className="field">
      {label !== undefined && (
        <label className="label" htmlFor={id}>
          {label}
        </label>
      )}
      <input id={id} className={classes} {...rest} />
    </div>
  );
}

/* ── status ─────────────────────────────────────────────────────────────── */

type Tone = 'neutral' | 'ok' | 'warn' | 'danger';

export function Badge({
  tone = 'neutral',
  children,
  ...rest
}: {
  tone?: Tone | undefined;
  children: ReactNode;
} & Record<string, unknown>): ReactElement {
  const classes = ['badge', tone === 'neutral' ? '' : `badge--${tone}`].filter(Boolean).join(' ');
  return (
    <span className={classes} {...rest}>
      <span className="badge__dot" />
      {children}
    </span>
  );
}

export function Alert({
  tone = 'warn',
  children,
}: {
  tone?: 'warn' | 'danger' | undefined;
  children: ReactNode;
}): ReactElement {
  return <div className={`alert alert--${tone}`}>{children}</div>;
}

export function Notice({
  text,
  tone = 'neutral',
}: {
  text: string | null;
  tone?: Tone | undefined;
}): ReactElement | null {
  if (text === null) {
    return null;
  }
  const classes = ['notice', tone === 'neutral' ? '' : `notice--${tone}`].filter(Boolean).join(' ');
  return (
    <p data-testid="notice" className={classes}>
      {text}
    </p>
  );
}

/* ── the recovery phrase ────────────────────────────────────────────────── */

/**
 * 🔒 The highest-stakes render in the product. Numbered cells, monospace, two columns — built so a
 * human can transcribe it onto paper without a mistake. There is NO copy button here and there
 * never will be (rules.md §1: other apps can read the clipboard). Do not add one.
 */
export function PhraseList({ words }: { words: readonly string[] }): ReactElement {
  return (
    <ol data-testid="mnemonic" className="phrase">
      {words.map((word, i) => (
        // `--i` drives the entrance stagger in CSS. Doing it here rather than with a ladder of
        // :nth-child rules means it is correct at ANY phrase length — the ladder stopped at 12 and
        // silently broke when phrases became 24 words. A cast is needed because custom properties
        // are not part of React's CSSProperties.
        <li key={`${String(i)}-${word}`} style={{ '--i': i } as CSSProperties}>
          {word}
        </li>
      ))}
    </ol>
  );
}
