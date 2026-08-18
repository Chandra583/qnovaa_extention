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
import { DISPLAY_CHAINS, chainConfig } from '../../config/chains';
import { readHistorySettings, type HistorySettings } from '../settings/history-settings';
import { Badge, Button, Notice, Screen } from '../ui';
import { TabBar } from './TabBar';

interface Props {
  readonly storage: StorageAdapter;
  readonly providerFor: (chainId: ChainId) => RpcProvider;
  readonly address: string;
  readonly onBack: () => void;
  readonly onSettings: () => void;
  /** Tab-bar navigation (spec §5.2) — the bar renders here too so it never vanishes on use. */
  readonly onTokens: () => void;
  readonly onPqLab: () => void;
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
  address,
  onBack,
  onSettings,
  onTokens,
  onPqLab,
}: Props): ReactElement {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState<HistorySettings>(OFF);
  const [historyError, setHistoryError] = useState<HistoryErrorCode | null>(null);

  /**
   * Per-chain remote rows for this session — the list is multi-chain (1.5.10), so each chain keeps
   * its own last-known-good (mirrors balances.ts). Refs, not state: the poll reads without
   * re-subscribing. `stoppedChains` holds chains whose remote fetch hit a terminal error this
   * session — we stop asking them, but the others keep polling.
   */
  const remoteByChain = useRef<Map<ChainId, readonly HistoryTx[]>>(new Map());
  const tokensByChain = useRef<Map<ChainId, readonly TokenTransferTx[]>>(new Map());
  const stoppedChains = useRef<Set<ChainId>>(new Set());

  const refresh = useCallback(async (): Promise<boolean> => {
    let pending: PendingTx[];
    try {
      pending = await reconcile(storage, providerFor, address); // pending → confirmed/failed
    } catch {
      pending = await listPending(storage, address); // offline: show what we have
    }

    const current = await readHistorySettings(storage);
    setSettings(current);

    if (current.enabled) {
      // Fan out over every displayed chain in parallel (mirrors balances.ts). `fetchRemoteHistory`
      // never throws, so one chain failing cannot affect the others — per-chain isolation is free.
      const toFetch = DISPLAY_CHAINS.filter((c) => !stoppedChains.current.has(c));
      const results = await Promise.all(
        toFetch.map((c) =>
          fetchRemoteHistory(current, historyProviderFor, c, address).then((r) => ({ chain: c, r })),
        ),
      );
      let lastError: HistoryErrorCode | null = null;
      for (const { chain, r } of results) {
        // 🔒 On success replace this chain's rows; on failure KEEP its last-known (never blank).
        if (r.error === null) {
          remoteByChain.current.set(chain, r.txs);
          tokensByChain.current.set(chain, r.tokens);
        } else {
          lastError = r.error;
          if (isTerminal(r.error)) {
            stoppedChains.current.add(chain);
          }
        }
      }
      setHistoryError(lastError);
    }

    const allRemote = [...remoteByChain.current.values()].flat();
    const allTokens = [...tokensByChain.current.values()].flat();
    setItems(toActivity(pending, allRemote, allTokens, address));
    setLoaded(true);
    return pending.some((t) => t.status === 'pending');
  }, [address, providerFor, storage]);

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
      {/* spec §5.2: the bar renders here too. A tab bar that vanishes when you use it turns
          navigation into a one-way trip and leaves Back as the only exit. `activity-back` stays —
          two ways home is fine, removing an asserted one is not. */}
      <TabBar
        current="activity"
        backupVerified
        onTokens={onTokens}
        onActivity={() => undefined}
        onPqLab={onPqLab}
      />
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
                <span className="activity__chain faint" data-testid="activity-chain">
                  {chainConfig(item.chainId).name}
                </span>
                <a
                  className="link mono"
                  data-testid="activity-link"
                  // 🔒 Per-ROW explorer — the list is multi-chain, so a global URL would point an
                  // ETH tx at BscScan. Each row links to its own chain's explorer (1.5.10).
                  href={`${chainConfig(item.chainId).explorerUrl}/tx/${item.hash}`}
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
