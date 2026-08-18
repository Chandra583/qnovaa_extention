/**
 * Wallet section navigation (spec §5).
 *
 * 🔒 NOT ARIA TABS, and that is a correctness decision rather than a stylistic one. ARIA tabs
 * promise a `tabpanel` in the same document that swaps without navigation; these entries change
 * ROUTES and unmount the screen. Using `role="tablist"` here would tell assistive technology
 * something false about what pressing the control does. It is a `<nav>` of buttons, with the
 * current one marked `aria-current="page"`.
 *
 * 🔒 `goto-activity` and `goto-pqlab` are asserted by 17 e2e specs. They must not be renamed,
 * removed, or made conditional on this component's own state — the bar inherits the ids rather than
 * the old standalone buttons keeping them elsewhere.
 *
 * No tab state is stored anywhere. The route is the state.
 */
import type { ReactElement } from 'react';

export type WalletTab = 'tokens' | 'activity' | 'pqlab';

interface TabBarProps {
  readonly current: WalletTab;
  /** Disabled until the recovery phrase is backed up (FR-1.2). Tokens is never gated. */
  readonly backupVerified: boolean;
  readonly onTokens: () => void;
  readonly onActivity: () => void;
  readonly onPqLab: () => void;
}

/**
 * Renders on Home, Activity AND PQ Lab, with the corresponding entry current.
 *
 * A tab bar that vanishes when you use it is worse than no tab bar: it turns navigation into a
 * one-way trip and leaves `Back` as the only exit. The existing `activity-back` / `pqlab-back`
 * buttons stay — two ways home is fine, removing an asserted one is not.
 */
export function TabBar({
  current,
  backupVerified,
  onTokens,
  onActivity,
  onPqLab,
}: TabBarProps): ReactElement {
  /** 🔒 Reading a balance risks nothing, so Tokens is never gated on backup. */
  const gated = !backupVerified;
  const entries = [
    { id: 'tokens' as const, label: 'Tokens', testId: 'goto-tokens', onClick: onTokens, disabled: false },
    { id: 'activity' as const, label: 'Activity', testId: 'goto-activity', onClick: onActivity, disabled: gated },
    { id: 'pqlab' as const, label: 'PQ Lab', testId: 'goto-pqlab', onClick: onPqLab, disabled: gated },
  ];

  return (
    <nav className="tabs" aria-label="Wallet sections">
      {entries.map((e) => (
        <button
          key={e.id}
          type="button"
          className={`tab${e.id === current ? ' tab--on' : ''}`}
          data-testid={e.testId}
          onClick={e.onClick}
          disabled={e.disabled}
          aria-disabled={e.disabled}
          aria-current={e.id === current ? 'page' : undefined}
          title={e.disabled ? 'Available once your recovery phrase is backed up.' : undefined}
        >
          {e.label}
        </button>
      ))}
    </nav>
  );
}
