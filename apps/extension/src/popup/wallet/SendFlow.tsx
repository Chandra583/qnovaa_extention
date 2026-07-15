/**
 * Send flow (task 1.5.3 + 1.5.5): compose → PREVIEW (mandatory) → sent.
 *
 * 🔒 THE PREVIEW IS UNSKIPPABLE. There is no button that signs without first showing the decoded
 * action, the fee, the chain, and the simulation verdict (rules.md §1: one path, no bypasses). A
 * transaction that simulation says would revert is BLOCKED — the confirm button is disabled and the
 * reason is shown. Native BNB only here; BEP-20 is 1.5.4.
 */
import { useCallback, useState, type ReactElement } from 'react';
import { NATIVE_DECIMALS, formatAmount, type RpcProvider, type StorageAdapter } from '@qnovaa/core';
import type { VaultClient } from '../vault/client';
import {
  maxSendableWei,
  normalizeRecipient,
  parseBnb,
  prepareNativeSend,
  send,
  type PreparedSend,
} from '../tx/send';
import { Alert, Badge, Button, Card, Field, Notice, Screen } from '../ui';

interface Props {
  readonly client: VaultClient;
  readonly rpc: RpcProvider;
  readonly storage: StorageAdapter;
  readonly from: string;
  readonly chainId: 56 | 97;
  readonly networkName: string;
  readonly nativeSymbol: string;
  readonly explorerUrl: string;
  readonly onBack: () => void;
}

type Step = 'compose' | 'preview' | 'sent';

export function SendFlow({
  client,
  rpc,
  storage,
  from,
  chainId,
  networkName,
  nativeSymbol,
  explorerUrl,
  onBack,
}: Props): ReactElement {
  const [step, setStep] = useState<Step>('compose');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedSend | null>(null);
  const [sentHash, setSentHash] = useState<string | null>(null);

  const recipientValid = (() => {
    if (to.trim() === '') return null;
    try {
      normalizeRecipient(to);
      return true;
    } catch {
      return false;
    }
  })();

  const onReview = useCallback(async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const valueWei = parseBnb(amount);
      if (valueWei <= 0n) {
        setNotice('Enter an amount greater than zero.');
        return;
      }
      const p = await prepareNativeSend(rpc, storage, from, chainId, to, valueWei);
      setPrepared(p);
      setStep('preview');
    } catch {
      setNotice('Check the recipient address and amount.');
    } finally {
      setBusy(false);
    }
  }, [amount, chainId, from, rpc, storage, to]);

  const onMax = useCallback(async (): Promise<void> => {
    try {
      const balance = await rpc.getBalance(from);
      const fee = await rpc.getFeeData();
      const gasPrice = fee.gasPrice ?? 1_000_000_000n;
      const max = maxSendableWei(balance, 21_000n, gasPrice);
      setAmount(formatAmount(max, NATIVE_DECIMALS));
    } catch {
      setNotice('Could not read your balance.');
    }
  }, [from, rpc]);

  const onConfirm = useCallback(async (): Promise<void> => {
    if (!prepared) return;
    setBusy(true);
    setNotice(null);
    try {
      const hash = await send(client, rpc, storage, from, 0, prepared, Date.now());
      setSentHash(hash);
      setStep('sent');
    } catch {
      setNotice('Could not broadcast the transaction.');
    } finally {
      setBusy(false);
    }
  }, [client, from, prepared, rpc, storage]);

  // ── sent ────────────────────────────────────────────────────────────────
  if (step === 'sent' && sentHash) {
    return (
      <Screen title="Sent" subtitle="Your transaction is on its way." footer={
        <Button data-testid="send-done" onClick={onBack}>Done</Button>
      }>
        <div className="stack" style={{ textAlign: 'center' }}>
          <Badge tone="ok">Broadcast</Badge>
          <Card>
            <p className="address" data-testid="sent-hash">{sentHash}</p>
          </Card>
          <a
            data-testid="explorer-link"
            className="link"
            href={`${explorerUrl}/tx/${sentHash}`}
            target="_blank"
            rel="noreferrer"
          >
            View on explorer ↗
          </a>
        </div>
      </Screen>
    );
  }

  // ── preview (mandatory) ───────────────────────────────────────────────────
  if (step === 'preview' && prepared) {
    const { action, simulation, intent, maxFeeWei } = prepared;
    const blocked = !simulation.ok;
    const unlimited = action.kind === 'approve' && action.unlimited;
    return (
      <Screen
        title="Review"
        subtitle="Confirm exactly what you're signing."
        footer={
          <Button variant="ghost" data-testid="preview-back" onClick={() => setStep('compose')}>
            Back
          </Button>
        }
      >
        <div className="stack">
          <Card>
            <div className="kv"><span>Action</span><strong data-testid="preview-action">
              {action.kind === 'native' ? `Send ${nativeSymbol}` : action.kind}
            </strong></div>
            <div className="kv"><span>To</span><strong className="mono">{shorten(intent.to)}</strong></div>
            <div className="kv"><span>Amount</span><strong data-testid="preview-amount">
              {formatAmount(intent.value, NATIVE_DECIMALS)} {nativeSymbol}
            </strong></div>
            <div className="kv"><span>Max fee</span><strong>{formatAmount(maxFeeWei, NATIVE_DECIMALS)} {nativeSymbol}</strong></div>
            <div className="kv"><span>Network</span><Badge>{networkName}</Badge></div>
          </Card>

          {/* 🔒 Simulation verdict — the whole reason this screen exists. */}
          {blocked ? (
            <Alert tone="danger">
              <strong data-testid="sim-blocked">This transaction would fail.</strong>{' '}
              {simulation.revertReason ?? 'It reverts on-chain.'} It has not been sent.
            </Alert>
          ) : (
            <Badge tone="ok" data-testid="sim-ok">Simulation passed</Badge>
          )}

          {/* 🔒 Unlimited approval → red warning + it's the confirm gate (1.5.5.3). */}
          {unlimited && (
            <Alert tone="danger">
              <strong>Unlimited approval.</strong> This lets the contract spend ALL of this token,
              forever. Only continue if you fully trust it.
            </Alert>
          )}

          <Button
            data-testid="confirm-send"
            variant={unlimited ? 'danger' : 'primary'}
            disabled={busy || blocked}
            onClick={() => void onConfirm()}
          >
            {busy ? 'Sending…' : blocked ? 'Blocked' : 'Confirm & send'}
          </Button>
          <Notice text={notice} tone="danger" />
        </div>
      </Screen>
    );
  }

  // ── compose ───────────────────────────────────────────────────────────────
  return (
    <Screen
      title="Send"
      subtitle={`Send ${nativeSymbol} on ${networkName}.`}
      footer={
        <Button variant="ghost" data-testid="send-back" onClick={onBack}>
          Back
        </Button>
      }
    >
      <div className="stack">
        <Field
          data-testid="send-to"
          id="send-to"
          label="Recipient address"
          placeholder="0x…"
          className="input--mono"
          invalid={recipientValid === false}
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
        {recipientValid === false && (
          <p data-testid="bad-recipient" className="notice notice--danger">
            Not a valid address (check the EIP-55 checksum).
          </p>
        )}
        <div>
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="label">Amount ({nativeSymbol})</span>
            <button type="button" className="linkbtn" data-testid="send-max" onClick={() => void onMax()}>
              Max
            </button>
          </div>
          <Field
            data-testid="send-amount"
            id="send-amount"
            type="text"
            inputMode="decimal"
            placeholder="0.0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <Button
          data-testid="send-review"
          disabled={busy || recipientValid !== true || amount.trim() === ''}
          onClick={() => void onReview()}
        >
          {busy ? 'Checking…' : 'Review'}
        </Button>
        <Notice text={notice} tone="danger" />
      </div>
    </Screen>
  );
}

function shorten(addr: string): string {
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}
