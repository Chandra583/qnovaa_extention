/**
 * Activity list (task 1.5.6 + 1.5.7): the local pending-tx ledger, optionally merged with
 * incoming transfers from an explorer index.
 *
 * Two sources, deliberately unequal:
 *  - the LOCAL ledger is the durable half. It records every send, reconciles against the chain,
 *    and works offline. It is always shown.
 *  - REMOTE history is opt-in, session-lived, and best-effort. It is the only way to see money
 *    you RECEIVED (native transfers emit no logs, so there is nothing to subscribe to).
 *
 * 🔒 A remote failure can never blank the list: every failure path feeds `toActivity` an empty
 * remote array, and the local rows survive by construction (see tx/activity.ts).
 * 🔒 Remote rows are NOT cached to storage — `e2e/audit.spec.ts` forbids any 40+ char hex run at
 * rest, and a tx hash is 64. Keeping them in component state sidesteps that entirely, at the cost
 * of a ~500ms refetch on each popup open. Worth it.
 */
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import type {
  ChainId,
  HistoryErrorCode,
  HistoryTx,
  RpcProvider,
  StorageAdapter,
  TokenTransferTx,
} from '@qnovaa/core';
import { listPending, reconcile, type PendingTx } from '../tx/ledger';
import { toActivity, type ActivityItem } from '../tx/activity';
import { fetchRemoteHistory, isTerminal } from '../tx/history';
import { historyProviderFor } from '../../config/history';
import { readHistorySettings, type HistorySettings } from '../settings/history-settings';
import { Badge, Button, Notice, Screen } from '../ui';

interface Props {
  readonly storage: StorageAdapter;
  readonly providerFor: (chainId: ChainId) => RpcProvider;
  readonly explorerUrl: string;
  readonly address: string;
  readonly chainId: ChainId;
  readonly nativeSymbol: string;
  readonly onBack: () => void;
  readonly onSettings: () => void;
}

const POLL_MS = 6_000;

const OFF: HistorySettings = { enabled: false, apiKey: '' };

function statusBadge(status: ActivityItem['status']): ReactElement {
  if (status === 'confirmed') return <Badge tone="ok">Confirmed</Badge>;
  if (status === 'failed') return <Badge tone="danger">Failed</Badge>;
  return <Badge tone="warn">Pending</Badge>;
}

function shorten(s: string): string {
  return `${s.slice(0, 10)}…${s.slice(-6)}`;
}

/** U+2212 for out (matching 1.5.6), '+' for in, nothing for a self-send — it is not a change. */
function sign(direction: ActivityItem['direction']): string {
  if (direction === 'in') return '+';
  if (direction === 'out') return '−';
  return '';
}

/** 🔒 Authored copy, never the explorer's own message (rules.md §2). */
function historyNotice(code: HistoryErrorCode): string {
  switch (code) {
    case 'no-key':
      return 'Add your Etherscan API key in Settings to see incoming transfers.';
    case 'bad-key':
      return 'Etherscan rejected that API key. Check it in Settings.';
    case 'rate-limited':
      return 'Etherscan is rate-limiting this key. Incoming transfers may be incomplete.';
    case 'unsupported-chain':
      return 'Incoming transfers are not available on this chain.';
    default:
      return "Couldn't load incoming transfers. Your sends are unaffected.";
  }
}

export function ActivityScreen({
  storage,
  providerFor,
  explorerUrl,
  address,
  chainId,
  nativeSymbol,
  onBack,
  onSettings,
}: Props): ReactElement {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState<HistorySettings>(OFF);
  const [historyError, setHistoryError] = useState<HistoryErrorCode | null>(null);

  /** Remote rows for this session. A ref, not state: the poll reads it without re-subscribing. */
  const remote = useRef<readonly HistoryTx[]>([]);
  /** Remote BEP-20 rows for this session (task 1.5.8) — same lifetime, same rationale as `remote`. */
  const remoteTokens = useRef<readonly TokenTransferTx[]>([]);
  /** Once a remote fetch fails, stop asking for the rest of the session (see tx/history.ts). */
  const stopRemote = useRef(false);

  const refresh = useCallback(async (): Promise<boolean> => {
    let pending: PendingTx[];
    try {
      pending = await reconcile(storage, providerFor); // pending → confirmed/failed
    } catch {
      pending = await listPending(storage); // offline: show what we have
    }

    if (!stopRemote.current) {
      const current = await readHistorySettings(storage);
      setSettings(current);
      const result = await fetchRemoteHistory(current, historyProviderFor, chainId, address);
      // 🔒 On failure `result.txs`/`result.tokens` are [] — but we keep the PREVIOUS remote rows
      // rather than replace them with nothing, mirroring balances.ts: a transient failure keeps
      // last-known. Both sources move together (they succeed or fail as a pair — see tx/history.ts).
      if (result.error === null) {
        remote.current = result.txs;
        remoteTokens.current = result.tokens;
      }
      setHistoryError(result.error);
      if (isTerminal(result.error)) {
        stopRemote.current = true;
      }
    }

    setItems(toActivity(pending, remote.current, remoteTokens.current, address, nativeSymbol));
    setLoaded(true);
    return pending.some((t) => t.status === 'pending');
  }, [address, chainId, nativeSymbol, providerFor, storage]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    // Poll while the popup is open, but STOP once nothing is pending — no busy-loop, no stale deps.
    const tick = (): void => {
      void refresh().then((stillPending) => {
        if (!cancelled && stillPending) {
          timer = setTimeout(tick, POLL_MS);
        }
      });
    };
    tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [refresh]);

  const subtitle = settings.enabled
    ? 'Sends from this device, plus transfers you received.'
    : "Transactions you've sent from this device.";

  return (
    <Screen
      title="Activity"
      subtitle={subtitle}
      footer={<Button variant="ghost" data-testid="activity-back" onClick={onBack}>Back</Button>}
    >
      {historyError !== null && (
        <Notice
          text={historyNotice(historyError)}
          tone={historyError === 'bad-key' ? 'danger' : 'neutral'}
        />
      )}

      {loaded && items.length === 0 ? (
        <p data-testid="activity-empty" className="faint" style={{ textAlign: 'center', marginTop: 24 }}>
          No transactions yet. Your sends will appear here.
        </p>
      ) : (
        <ul data-testid="activity-list" className="activity">
          {items.map((item) => (
            <li key={item.id} className="activity__row" data-testid="activity-row">
              <div className="activity__main">
                <span
                  className={`activity__amt${item.direction === 'in' ? ' activity__amt--in' : ''}`}
                  data-testid="activity-amt"
                >
                  {sign(item.direction)}
                  {item.label}
                </span>
                <a
                  className="link mono"
                  data-testid="activity-link"
                  href={`${explorerUrl}/tx/${item.hash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {shorten(item.hash)} ↗
                </a>
                {item.fee !== undefined && (
                  <span className="activity__fee faint" data-testid="activity-fee">
                    Fee {item.fee}
                  </span>
                )}
              </div>
              {statusBadge(item.status)}
            </li>
          ))}
        </ul>
      )}

      {/*
        🔒 THE DISCOVERABILITY HINT. This is the actual fix for the reported confusion: a user
        who receives BNB sees the balance move and comes here to find nothing. A setting nobody
        can find fixes nothing, so the empty case has to explain itself and offer the way out.
      */}
      {!settings.enabled && (
        <p className="faint" data-testid="history-hint" style={{ marginTop: 16, textAlign: 'center' }}>
          Received something? It moves your balance but has no row here.{' '}
          <button type="button" className="link" data-testid="history-hint-link" onClick={onSettings}>
            Show incoming transfers →
          </button>
        </p>
      )}
    </Screen>
  );
}
