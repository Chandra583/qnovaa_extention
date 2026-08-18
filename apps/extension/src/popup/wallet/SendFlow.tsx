/**
 * Send flow (task 1.5.3 + 1.5.4 + 1.5.5): pick asset → compose → PREVIEW (mandatory) → sent.
 *
 * 🔒 THE PREVIEW IS UNSKIPPABLE for every asset — native BNB and BEP-20 alike route through the same
 * simulate → preview → confirm (rules.md §1: one path, no bypasses). A reverting tx is BLOCKED; an
 * unlimited approval gets a red warning. 🔒 Token amounts scale by the token's OWN decimals (read
 * from chain), never assumed — a wrong-decimals send is a fund-loss bug.
 */
import { useCallback, useEffect, useState, type ReactElement } from 'react';
import {
  NATIVE_DECIMALS,
  checksumAddress,
  curatedTokens,
  fetchToken,
  formatAmount,
  tokenBalance,
  type RpcProvider,
  type StorageAdapter,
  type TokenInfo,
} from '@qnovaa/core';
import type { VaultClient } from '../vault/client';
import {
  maxSendableWei,
  normalizeRecipient,
  parseBnb,
  prepareNativeSend,
  prepareTokenSend,
  send,
  type PreparedSend,
} from '../tx/send';
import { addToken, readTokens } from '../settings/tokens';
import { tokenIconFor } from '../settings/token-icons';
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
/** null = native BNB; a TokenInfo = that BEP-20. */
type Asset = TokenInfo | null;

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
  const [asset, setAsset] = useState<Asset>(null);
  const [tokens, setTokens] = useState<TokenInfo[]>([...curatedTokens(chainId)]);
  const [adding, setAdding] = useState(false);
  const [customAddr, setCustomAddr] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedSend | null>(null);
  const [sentHash, setSentHash] = useState<string | null>(null);

  // Merge the user's PERSISTED tokens into the curated seed on mount. SendFlow remounts per chain
  // (App.tsx `key={chainId}`), so this loads exactly the active chain's list. Deduped by address so
  // a token that is both curated and persisted shows once. A read failure leaves the seed untouched.
  useEffect(() => {
    let cancelled = false;
    void readTokens(storage, chainId).then((saved) => {
      if (cancelled || saved.length === 0) {
        return;
      }
      setTokens((prev) => {
        const seen = new Set(prev.map((t) => t.address.toLowerCase()));
        const merged = [...prev];
        for (const t of saved) {
          if (!seen.has(t.address.toLowerCase())) {
            merged.push(t);
          }
        }
        return merged;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [storage, chainId]);

  const symbol = asset ? asset.symbol : nativeSymbol;

  const recipientValid = (() => {
    if (to.trim() === '') return null;
    try {
      normalizeRecipient(to);
      return true;
    } catch {
      return false;
    }
  })();

  // ── custom token: fetch symbol/decimals from chain, then the user confirms by seeing them ──
  const onAddCustom = useCallback(async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const addr = checksumAddress(customAddr.trim());
      if (tokens.some((t) => t.address === addr)) {
        setNotice('That token is already in your list.');
        return;
      }
      const info = await fetchToken(rpc, addr); // 🔒 reads symbol/decimals from chain
      setTokens((prev) => [...prev, info]);
      setAsset(info);
      setAdding(false);
      setCustomAddr('');
      // 🔒 Persist so it comes back as a chip next time — same chain only. `info` is chain-verified
      // (fetchToken read its symbol/decimals); nothing invented is written. A persist failure must
      // not undo the in-memory add, so it is best-effort and swallowed here.
      await addToken(storage, chainId, info).catch(() => undefined);
    } catch {
      setNotice('Could not read that address as a token. Check the contract address.');
    } finally {
      setBusy(false);
    }
  }, [customAddr, rpc, tokens, storage, chainId]);

  const onReview = useCallback(async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      const p = asset
        ? await prepareTokenSend(rpc, storage, from, chainId, asset, to, amount)
        : await prepareNativeSend(rpc, storage, from, chainId, to, parseBnb(amount), nativeSymbol);
      if (asset === null && parseBnb(amount) <= 0n) {
        setNotice('Enter an amount greater than zero.');
        return;
      }
      setPrepared(p);
      setStep('preview');
    } catch {
      setNotice('Check the recipient address and amount.');
    } finally {
      setBusy(false);
    }
  }, [amount, asset, chainId, from, nativeSymbol, rpc, storage, to]);

  const onMax = useCallback(async (): Promise<void> => {
    try {
      if (asset === null) {
        const balance = await rpc.getBalance(from);
        const fee = await rpc.getFeeData();
        const gasPrice = fee.gasPrice ?? 1_000_000_000n;
        setAmount(formatAmount(maxSendableWei(balance, 21_000n, gasPrice), NATIVE_DECIMALS));
      }
      // For tokens, "max" = full token balance (gas is paid in native, not the token).
      else {
        const bal = await tokenBalance(rpc, asset.address, from);
        setAmount(formatAmount(bal, asset.decimals));
      }
    } catch {
      setNotice('Could not read your balance.');
    }
  }, [asset, from, rpc]);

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

  // ── sent ──────────────────────────────────────────────────────────────────
  if (step === 'sent' && sentHash) {
    return (
      <Screen
        title="Sent"
        subtitle="Your transaction is on its way."
        footer={<Button data-testid="send-done" onClick={onBack}>Done</Button>}
      >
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

  // ── preview (mandatory) ─────────────────────────────────────────────────────
  if (step === 'preview' && prepared) {
    const { action, simulation, intent, maxFeeWei, displayAmount, displaySymbol } = prepared;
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
              {action.kind === 'transfer' ? `Send ${displaySymbol}` : action.kind === 'native' ? `Send ${displaySymbol}` : action.kind}
            </strong></div>
            <div className="kv"><span>To</span><strong className="mono">{shorten(recipientOf(action, intent.to))}</strong></div>
            <div className="kv"><span>Amount</span><strong data-testid="preview-amount">
              {displayAmount} {displaySymbol}
            </strong></div>
            <div className="kv"><span>Max fee</span><strong>{formatAmount(maxFeeWei, NATIVE_DECIMALS)} {nativeSymbol}</strong></div>
            <div className="kv"><span>Network</span><Badge>{networkName}</Badge></div>
          </Card>

          {blocked ? (
            <Alert tone="danger">
              <strong data-testid="sim-blocked">This transaction would fail.</strong>{' '}
              {simulation.revertReason ?? 'It reverts on-chain.'} It has not been sent.
            </Alert>
          ) : (
            <Badge tone="ok" data-testid="sim-ok">Simulation passed</Badge>
          )}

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

  // ── compose ─────────────────────────────────────────────────────────────────
  return (
    <Screen
      title="Send"
      subtitle={`On ${networkName}.`}
      footer={<Button variant="ghost" data-testid="send-back" onClick={onBack}>Back</Button>}
    >
      <div className="stack">
        {/* asset selector */}
        <div>
          <span className="label">Asset</span>
          <div className="chips" data-testid="asset-list">
            <button
              type="button"
              data-testid="asset-native"
              className={`chip${asset === null ? ' chip--on' : ''}`}
              onClick={() => setAsset(null)}
            >
              {nativeSymbol}
            </button>
            {tokens.map((t) => (
              <button
                key={t.address}
                type="button"
                data-testid={`asset-${t.symbol}`}
                className={`chip${asset?.address === t.address ? ' chip--on' : ''}`}
                onClick={() => setAsset(t)}
              >
                {/* Artwork is optional and address-keyed; a token without one keeps the
                    text-only chip it has always had. See settings/token-icons.ts. */}
                {tokenIconFor(t.address) !== null && (
                  <img
                    className="chip__icon"
                    src={tokenIconFor(t.address) ?? undefined}
                    alt=""
                    aria-hidden="true"
                    width={16}
                    height={16}
                  />
                )}
                {t.symbol}
              </button>
            ))}
            <button type="button" className="chip chip--add" data-testid="asset-add" onClick={() => setAdding((v) => !v)}>
              + Token
            </button>
          </div>
        </div>

        {adding && (
          <div className="stack-sm">
            <Field
              data-testid="custom-token"
              id="custom-token"
              label="Token contract address"
              placeholder="0x…"
              className="input--mono"
              value={customAddr}
              onChange={(e) => setCustomAddr(e.target.value)}
            />
            <Button data-testid="custom-token-add" variant="secondary" disabled={busy || customAddr.trim() === ''} onClick={() => void onAddCustom()}>
              {busy ? 'Reading token…' : 'Add token'}
            </Button>
            <p className="faint">🔒 The symbol and decimals are read from the contract — verify they match the token you mean.</p>
          </div>
        )}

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
            <span className="label" data-testid="send-amount-label">Amount ({symbol})</span>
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

/** The real recipient: for a token transfer it's inside the decoded action, not intent.to. */
function recipientOf(action: PreparedSend['action'], fallback: string): string {
  return action.kind === 'transfer' ? action.to : fallback;
}

