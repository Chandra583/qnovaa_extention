/**
 * Popup design-system primitives.
 *
 * 🔒 No UI library, no icon font, no webfont (rules.md §1 — no third-party code on a surface that
 * can hold an unlocked vault). The brand mark below is an inline SVG for exactly that reason.
 *
 * Screens compose these; screens do not write styles. See styles.css for the tokens and for why
 * addresses and recovery words are monospace (a misread character here costs money).
 */
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactElement, ReactNode } from 'react';

/* ── brand ──────────────────────────────────────────────────────────────── */

/**
 * The QNovaa mark: a nova core with a tilted orbit.
 *
 * The previous mark was a ring plus a diagonal stroke, which — at 24px — read unmistakably as a
 * MAGNIFYING GLASS. A wallet whose logo looks like a search icon is a wallet nobody trusts. This
 * one is a four-point nova (the brand) inside an orbital ellipse (the "every era" thesis), and it
 * still resolves at 20px. Inline SVG: 🔒 no icon font, no third-party asset (rules.md §1).
 */
export function Mark({ size = 24 }: { size?: number | undefined }): ReactElement {
  return (
    <svg
      className="mark"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="qn-grad" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
          <stop stopColor="#a78bff" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      {/* the ring — the era the key outlives. Thin, so it frames rather than competes. */}
      <circle
        cx="12"
        cy="12"
        r="10.4"
        stroke="url(#qn-grad)"
        strokeWidth="1.2"
        opacity="0.42"
      />
      {/* the nova — solid and crisp, so the mark still reads at 20px */}
      <path
        d="M12 3.6c.72 4.35 3.33 6.96 7.68 7.68-4.35.72-6.96 3.33-7.68 7.68-.72-4.35-3.33-6.96-7.68-7.68 4.35-.72 6.96-3.33 7.68-7.68Z"
        fill="url(#qn-grad)"
      />
    </svg>
  );
}

export function Brand({ meta }: { meta?: string | undefined }): ReactElement {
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
  meta?: string | undefined;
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
        <li key={`${String(i)}-${word}`}>{word}</li>
      ))}
    </ol>
  );
}
