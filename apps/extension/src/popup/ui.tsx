/**
 * Shared popup primitives. Deliberately tiny and dependency-free — no UI library, no CSS
 * framework (rules.md: no third-party scripts on a surface that can hold an unlocked vault).
 */
import type { CSSProperties, ReactElement, ReactNode } from 'react';

export const S = {
  main: {
    minWidth: 340,
    minHeight: 480, // Chrome renders the passkey dialog INSIDE the popup — give it room.
    padding: 16,
    fontFamily: 'system-ui, sans-serif',
    color: '#111',
  } satisfies CSSProperties,
  h1: { fontSize: 17, margin: '0 0 4px' } satisfies CSSProperties,
  sub: { color: '#666', fontSize: 12, margin: '0 0 12px' } satisfies CSSProperties,
  input: {
    width: '100%',
    boxSizing: 'border-box',
    padding: 6,
    marginBottom: 8,
    fontSize: 13,
  } satisfies CSSProperties,
  row: { display: 'flex', gap: 8, flexWrap: 'wrap' } satisfies CSSProperties,
  btn: { padding: '6px 10px', fontSize: 13, cursor: 'pointer' } satisfies CSSProperties,
  primary: {
    padding: '8px 12px',
    fontSize: 13,
    width: '100%',
    cursor: 'pointer',
    fontWeight: 600,
  } satisfies CSSProperties,
  danger: { color: '#b00020' } satisfies CSSProperties,
  note: { color: '#666', fontSize: 12 } satisfies CSSProperties,
  warn: {
    background: '#fff4e5',
    border: '1px solid #ffcc80',
    padding: 8,
    fontSize: 12,
    marginBottom: 8,
  } satisfies CSSProperties,
  mono: { wordBreak: 'break-all', fontFamily: 'ui-monospace, monospace' } satisfies CSSProperties,
};

export function Screen({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <main style={S.main}>
      <h1 style={S.h1}>{title}</h1>
      {subtitle !== undefined && <p style={S.sub}>{subtitle}</p>}
      {children}
    </main>
  );
}

export function Notice({ text }: { text: string | null }): ReactElement | null {
  return text === null ? null : (
    <p data-testid="notice" style={S.note}>
      {text}
    </p>
  );
}
