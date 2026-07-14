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

/** The QNovaa mark: a nova core with an orbital ring. Inline SVG — no icon font. */
function Mark(): ReactElement {
  return (
    <svg className="brand__mark" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="qn" x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
          <stop stopColor="#9b83ff" />
          <stop offset="1" stopColor="#22d3ee" />
        </linearGradient>
      </defs>
      <circle cx="12" cy="12" r="9.25" stroke="url(#qn)" strokeWidth="1.5" opacity="0.55" />
      <circle cx="12" cy="12" r="4.25" fill="url(#qn)" />
      <path d="M15 15L20 20" stroke="url(#qn)" strokeWidth="2.25" strokeLinecap="round" />
    </svg>
  );
}

export function Brand({ meta }: { meta?: string | undefined }): ReactElement {
  return (
    <header className="brand">
      <Mark />
      <h1 className="brand__name">QNovaa</h1>
      {meta !== undefined && <span className="brand__meta">{meta}</span>}
    </header>
  );
}

/* ── layout ─────────────────────────────────────────────────────────────── */

export function Screen({
  title,
  subtitle,
  meta,
  children,
  footer,
}: {
  title?: string | undefined;
  subtitle?: string | undefined;
  meta?: string | undefined;
  children: ReactNode;
  footer?: ReactNode | undefined;
}): ReactElement {
  return (
    <main className="screen">
      <Brand meta={meta} />
      <div className="screen__body">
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
