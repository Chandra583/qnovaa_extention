/**
 * Import a token by contract address (spec §8).
 *
 * ONE implementation, mounted in both Home and Send. It previously lived only inside `SendFlow`,
 * which meant the wallet's main screen had no way to add a token at all.
 *
 * 🔒 NO ADDRESS IS EVER INVENTED. Every entry originates from a contract the user pasted, which
 * `fetchToken` then read from chain. There is deliberately no search, no token-list URL, no
 * "popular tokens", no autocomplete: each would mean either a network call that discloses which
 * tokens this wallet is interested in, or a source of addresses this wallet did not read itself.
 */
import { useState, type ReactElement } from 'react';
import {
  TokenImportError,
  checksumAddress,
  fetchToken,
  findSymbolCollision,
  type RpcProvider,
  type StorageAdapter,
  type TokenInfo,
} from '@qnovaa/core';
import type { ActiveChainId } from '../settings/network';
import { addToken } from '../settings/tokens';
import { Alert, Button, Card, Field, Notice } from '../ui';
import { TokenMark } from './TokenMark';

interface ImportTokenPanelProps {
  readonly rpc: RpcProvider;
  readonly storage: StorageAdapter;
  readonly chainId: ActiveChainId;
  readonly chainName: string;
  /** Already-listed tokens, for the duplicate check. */
  readonly existing: readonly TokenInfo[];
  readonly onAdded: (token: TokenInfo) => void;
  readonly onCancel: () => void;
}

/**
 * 🔒 ONE MESSAGE PER CAUSE. A generic "couldn't read that address" throws away a diagnosis the core
 * already made, and leaves the user with no idea whether they mistyped, pasted a wallet address, or
 * are simply offline.
 *
 * ⚠️ RPC failure is a FIFTH, SEPARATE case. `fetchToken` throws `TokenImportError` for the four
 * reasons below; a network failure propagates as something else entirely and must never be reported
 * as "this is not a token" — telling someone their address is bad when the truth is that we could
 * not reach the chain is a lie that sends them looking in the wrong place.
 */
function messageFor(err: unknown, chainName: string): string {
  if (err instanceof TokenImportError) {
    switch (err.reason) {
      case 'not-a-contract':
        return "There's no contract at that address. A token lives at a contract — a wallet address won't work here.";
      case 'no-decimals':
        return "That contract didn't say how many decimals it uses, so QNovaa can't scale amounts safely. It won't be imported.";
      case 'bad-decimals':
        return "That contract reports a decimals value QNovaa can't use. It won't be imported.";
      case 'unreadable':
        return "That contract didn't return a symbol QNovaa can display. It won't be imported.";
    }
  }
  return `Couldn't reach ${chainName} to check that address. Try again.`;
}

export function ImportTokenPanel({
  rpc,
  storage,
  chainId,
  chainName,
  existing,
  onAdded,
  onCancel,
}: ImportTokenPanelProps): ReactElement {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<TokenInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [duplicate, setDuplicate] = useState(false);

  // 🔒 Computed BEFORE the add is offered, never as a post-hoc warning once it is already listed.
  const impersonated = found === null ? null : findSymbolCollision(chainId, found);

  const lookUp = async (): Promise<void> => {
    setError(null);
    setDuplicate(false);
    setFound(null);

    let addr: string;
    try {
      // 🔒 Locally first: a typo costs no network round-trip and discloses nothing.
      addr = checksumAddress(value.trim());
    } catch {
      setError('Not a valid address (check the EIP-55 checksum).');
      return;
    }
    if (existing.some((t) => t.address.toLowerCase() === addr.toLowerCase())) {
      // The field keeps its value — the user may have pasted the wrong one of two similar addresses.
      setDuplicate(true);
      return;
    }

    setBusy(true);
    try {
      setFound(await fetchToken(rpc, addr));
    } catch (err) {
      setError(messageFor(err, chainName));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (): Promise<void> => {
    if (found === null) {
      return;
    }
    // A persist failure must not undo the in-memory add, so it is best-effort — the same contract
    // `SendFlow` has always had.
    await addToken(storage, chainId, found).catch(() => undefined);
    onAdded(found);
  };

  return (
    <div className="stack-sm" data-testid="import-panel" aria-busy={busy}>
      <span className="label">Import a token</span>

      {found === null ? (
        <>
          <Field
            data-testid="custom-token"
            id="custom-token"
            label="Token contract address"
            placeholder="0x…"
            className="input--mono"
            value={value}
            readOnly={busy}
            onChange={(e) => { setValue(e.target.value); }}
          />
          <p className="faint">
            Paste the contract address. QNovaa reads the symbol and decimals from the contract
            itself — never from what you type.
          </p>
          <div className="row">
            <Button
              data-testid="custom-token-lookup"
              variant="secondary"
              disabled={busy || value.trim() === ''}
              onClick={() => void lookUp()}
            >
              {busy ? 'Reading contract…' : 'Look up token'}
            </Button>
            <Button variant="ghost" data-testid="import-cancel" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          {impersonated !== null && (
            <div data-testid="spoof-warning">
              <Alert tone="danger">
              <strong>This contract copies a curated token&apos;s symbol.</strong>
              <br />
              It reports {found.symbol} — the same symbol as {impersonated.name} at{' '}
              <span className="mono">{impersonated.address}</span>. This is a different contract, at{' '}
              <span className="mono">{found.address}</span>. Scam tokens are made exactly this way.
                Only add it if you know precisely what it is.
              </Alert>
            </div>
          )}

          <Card>
            <div className="row">
              <TokenMark address={found.address} />
              <strong data-testid="preview-symbol">{found.symbol}</strong>
            </div>
            <div className="kv">
              <span>Symbol</span>
              <strong>{found.symbol}</strong>
            </div>
            <div className="kv">
              <span>Name</span>
              <strong>{found.name}</strong>
            </div>
            {/* 🔒 Decimals are SHOWN, not hidden: they decide where the decimal point lands on
                every future transfer, so the user gets to see what the contract claimed. */}
            <div className="kv">
              <span>Decimals</span>
              <strong data-testid="preview-decimals">{found.decimals}</strong>
            </div>
            <div className="kv">
              <span>Contract</span>
              <strong className="mono">
                {`${found.address.slice(0, 6)}…${found.address.slice(-4)}`}
                <span className="sr-only">{found.address}</span>
              </strong>
            </div>
          </Card>

          <p className="faint">
            Symbol and decimals were read from this contract, not from your input.
          </p>

          <div className="row">
            <Button
              data-testid="custom-token-add"
              variant={impersonated !== null ? 'danger' : 'primary'}
              onClick={() => void confirm()}
            >
              {impersonated !== null ? 'Add anyway' : 'Add token'}
            </Button>
            <Button variant="ghost" data-testid="import-cancel" onClick={onCancel}>
              Cancel
            </Button>
          </div>
        </>
      )}

      {duplicate && <Notice tone="warn" text="That token is already in your list." />}
      <Notice tone="danger" text={error} />
    </div>
  );
}
