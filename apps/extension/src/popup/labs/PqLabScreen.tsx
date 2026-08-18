/**
 * PQ Lab — the shipped, testnet-only post-quantum signing demonstration (ADR-022, phases.md 1.9.5).
 *
 * 🔒 COPY GUARDRAIL — READ BEFORE EDITING.
 * "quantum-READY", never "quantum-PROOF". This screen produces a REAL ML-DSA-44 signature, and
 * that is exactly why the copy has to be careful: a user who sees "post-quantum" next to their
 * wallet may reasonably conclude their coins are protected. They are not. Every balance in this
 * wallet is secured by ECDSA. PQ Lab holds nothing, has no address, and moves nothing.
 * Claiming immunity we do not have, on a product that holds people's money, is what product.md §8
 * calls "a fireable offense for the brand" — and this screen is the one most likely to be
 * screenshotted. (rules.md §3; product.md §6, §9 caveat 12; SECURITY.md §4.)
 *
 * 🔒 NEVER add: a deposit address, a QR code, a balance, a "receive" affordance, or a free-text
 * message input. The first four would imply an account that cannot spend (a fund-loss trap — a
 * 2,420-byte signature cannot be serialised into an EVM transaction). The last would turn an
 * unlocked vault into a blind-signing oracle.
 */
import { useCallback, useState, type ReactElement } from 'react';
import type { PqLabDemo, PqLabDemoEntry } from '../vault/client';
import { schemeLabel } from '../schemes';
import { Alert, Badge, Button, Card, Notice, Screen } from '../ui';
import { TabBar } from '../wallet/TabBar';

/**
 * 🔒 The approved claim (phases.md 1.9.1), pinned as a constant and asserted by exact match in
 * unit and e2e tests. NEVER "verified on-chain" — that is ADR-021's SLH-DSA path, not this one.
 */
export const PQ_LAB_CLAIM = 'ML-DSA-44 hybrid signing, verified in-wallet.';

interface Props {
  readonly onRun: () => Promise<PqLabDemo>;
  readonly onBack: () => void;
  /** Tab-bar navigation (spec §5.2) — the bar renders here too so it never vanishes on use. */
  readonly onTokens: () => void;
  readonly onActivity: () => void;
}

/** Head and tail of a long hex string — enough to compare on screen, short enough to read. */
function truncate(hex: string): string {
  return hex.length <= 34 ? hex : `${hex.slice(0, 20)}…${hex.slice(-12)}`;
}

function bytes(n: number): string {
  return `${n.toLocaleString('en-US')} B`;
}

function EntryCard({ entry }: { readonly entry: PqLabDemoEntry }): ReactElement {
  const scheme = String(entry.scheme);
  return (
    <Card>
      <div className="kv">
        <Badge tone={entry.scheme === 0x00 ? 'neutral' : 'warn'} data-testid={`pqlab-scheme-${scheme}`}>
          {schemeLabel(entry.scheme)}
        </Badge>
        <Badge tone={entry.verified ? 'ok' : 'danger'} data-testid={`pqlab-verified-${scheme}`}>
          {entry.verified ? 'Verified in-wallet ✓' : 'Verification FAILED'}
        </Badge>
      </div>
      <div className="kv">
        <span>Signature</span>
        <strong data-testid={`pqlab-sigsize-${scheme}`}>{bytes(entry.signatureBytes)}</strong>
      </div>
      {'publicKeyBytes' in entry ? (
        <div className="kv">
          <span>Public key</span>
          <strong data-testid={`pqlab-pksize-${scheme}`}>{bytes(entry.publicKeyBytes)}</strong>
        </div>
      ) : null}
      <p className="address" style={{ fontSize: 11, wordBreak: 'break-all' }}>
        {truncate(entry.signature)}
      </p>
    </Card>
  );
}

export function PqLabScreen({ onRun, onBack, onTokens, onActivity }: Props): ReactElement {
  const [result, setResult] = useState<PqLabDemo | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback((): void => {
    setBusy(true);
    setError(null);
    void onRun()
      .then(setResult)
      .catch(() => {
        setError("Couldn't run the demonstration. Your wallet is unaffected.");
      })
      .finally(() => {
        setBusy(false);
      });
  }, [onRun]);

  return (
    <Screen
      title="PQ Lab"
      subtitle="A real post-quantum signature, produced and checked on this device."
      footer={
        <Button variant="ghost" data-testid="pqlab-back" onClick={onBack}>
          Back
        </Button>
      }
    >
      {/* spec §5.2: the bar renders here too, so navigation is never one-way. */}
      <TabBar
        current="pqlab"
        backupVerified
        onTokens={onTokens}
        onActivity={onActivity}
        onPqLab={() => undefined}
      />
      <div className="stack">
        <div className="row">
          <Badge tone="warn">Testnet demonstration</Badge>
          <Badge tone="neutral">BNB Smart Chain Testnet (97)</Badge>
        </div>

        {/* 🔒 Standing, never dismissible. This screen sits beside fund-holding screens. */}
        <Alert tone="warn">
          <strong>This is a demonstration, not an account.</strong> There is no post-quantum address,
          no balance, and nothing here can receive or hold funds. Your coins are secured by ECDSA.
          Nothing is sent to any network.
        </Alert>

        <Button data-testid="pqlab-run" onClick={run} disabled={busy}>
          {busy ? 'Signing…' : result === null ? 'Run the demonstration' : 'Run it again'}
        </Button>

        <Notice text={error} tone="danger" />

        {result === null ? null : (
          <>
            <Card>
              <div className="kv">
                <span>Message signed</span>
              </div>
              <p data-testid="pqlab-message" style={{ fontSize: 12, wordBreak: 'break-word' }}>
                {result.message}
              </p>
              <div className="kv">
                <span>Digest</span>
                <strong data-testid="pqlab-digest" className="address" style={{ fontSize: 11 }}>
                  {truncate(result.digest)}
                </strong>
              </div>
              <p style={{ fontSize: 12, color: 'var(--text-dim)' }}>
                An EIP-191 personal-sign hash — deliberately not a transaction hash, so this
                signature cannot move anything.
              </p>
            </Card>

            {result.bundle.map((entry) => (
              <EntryCard key={entry.scheme} entry={entry} />
            ))}

            <p style={{ fontSize: 12, color: 'var(--text-dim)' }}>
              The same digest, signed twice — once by your existing ECDSA key, once by an ML-DSA-44
              key derived from the same recovery phrase. The wallet verified both itself, offline.
            </p>
            <p data-testid="pqlab-claim" style={{ fontSize: 12, fontWeight: 600 }}>
              {PQ_LAB_CLAIM}
            </p>
          </>
        )}
      </div>
    </Screen>
  );
}
