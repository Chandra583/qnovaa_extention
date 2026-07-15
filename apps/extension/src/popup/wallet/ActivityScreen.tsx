/**
 * Activity list (task 1.5.6): local transaction history from the pending-tx ledger, with status
 * badges and BscScan links.
 *
 * The ledger (`popup/tx/ledger.ts`) already records every send and reconciles it against the chain.
 * This screen reconciles on open (so a tx that confirmed while the popup was closed updates), then
 * polls a few times while open. History is per-device, public data only — hashes, nonces, amounts.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import type { ChainId, RpcProvider, StorageAdapter } from '@qnovaa/core';
import { listPending, reconcile, type PendingTx } from '../tx/ledger';
import { Badge, Button, Screen } from '../ui';

interface Props {
  readonly storage: StorageAdapter;
  readonly providerFor: (chainId: ChainId) => RpcProvider;
  readonly explorerUrl: string;
  readonly onBack: () => void;
}

const POLL_MS = 6_000;

function statusBadge(status: PendingTx['status']): ReactElement {
  if (status === 'confirmed') return <Badge tone="ok">Confirmed</Badge>;
  if (status === 'failed') return <Badge tone="danger">Failed</Badge>;
  return <Badge tone="warn">Pending</Badge>;
}

function shorten(s: string): string {
  return `${s.slice(0, 10)}…${s.slice(-6)}`;
}

export function ActivityScreen({
  storage,
  providerFor,
  explorerUrl,
  onBack,
}: Props): ReactElement {
  const [txs, setTxs] = useState<PendingTx[]>([]);
  const [loaded, setLoaded] = useState(false);

  /** Reconciles against the chain, updates the list, and reports whether anything is still pending. */
  const refresh = useCallback(async (): Promise<boolean> => {
    let list: PendingTx[];
    try {
      list = await reconcile(storage, providerFor); // pending → confirmed/failed
    } catch {
      list = await listPending(storage); // offline: show what we have
    }
    setTxs(list);
    setLoaded(true);
    return list.some((t) => t.status === 'pending');
  }, [providerFor, storage]);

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

  return (
    <Screen
      title="Activity"
      subtitle="Transactions you've sent from this device."
      footer={<Button variant="ghost" data-testid="activity-back" onClick={onBack}>Back</Button>}
    >
      {loaded && txs.length === 0 ? (
        <p data-testid="activity-empty" className="faint" style={{ textAlign: 'center', marginTop: 24 }}>
          No transactions yet. Your sends will appear here.
        </p>
      ) : (
        <ul data-testid="activity-list" className="activity">
          {txs.map((tx) => (
            <li key={tx.hash} className="activity__row" data-testid="activity-row">
              <div className="activity__main">
                <span className="activity__amt">−{tx.label}</span>
                <a
                  className="link mono"
                  data-testid="activity-link"
                  href={`${explorerUrl}/tx/${tx.hash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  {shorten(tx.hash)} ↗
                </a>
              </div>
              {statusBadge(tx.status)}
            </li>
          ))}
        </ul>
      )}
    </Screen>
  );
}
