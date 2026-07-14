/**
 * Unlock screen (phases.md 1.3.4, decision B: re-auth on every popup open).
 * Passkey first when a PRF credential is enrolled; the passphrase is ALWAYS available as the
 * recovery path (rules.md §3 Auth). 🔒 The passphrase lives in transient state only.
 */
import { useCallback, useState, type ReactElement } from 'react';
import type { VaultClient } from '../vault/client';
import { assertPasskeyGate, prfCredential, type PasskeyMeta } from '../auth/webauthn';
import { Badge, Button, Field, Notice, Or, Screen } from '../ui';

interface Props {
  readonly client: VaultClient;
  readonly passkey: PasskeyMeta | null;
  readonly onUnlocked: (address: string) => void;
  readonly notice: string | null;
  readonly setNotice: (value: string | null) => void;
}

export function UnlockScreen({
  client,
  passkey,
  onUnlocked,
  notice,
  setNotice,
}: Props): ReactElement {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);

  const canPasskey = passkey !== null && passkey.prfSupported;

  const onPasskey = useCallback(async (): Promise<void> => {
    if (!passkey) {
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const salt = await client.prfSaltFor(passkey.credentialId);
      if (salt === null) {
        setNotice('No passkey wrap for this vault — use your passphrase.');
        return;
      }
      const credential = await prfCredential(passkey.credentialId, salt);
      onUnlocked((await client.unlock(credential)).address);
    } catch {
      setNotice('Passkey cancelled — use your passphrase.');
    } finally {
      setBusy(false);
    }
  }, [client, onUnlocked, passkey, setNotice]);

  const onPassphrase = useCallback(async (): Promise<void> => {
    setBusy(true);
    setNotice(null);
    try {
      // phases.md 1.3.3.1 gate. 🔒 UX only — the worker never verifies this assertion.
      if (passkey && !passkey.prfSupported) {
        await assertPasskeyGate(passkey.credentialId);
      }
      onUnlocked((await client.unlock({ kind: 'pass', passphrase })).address);
    } catch {
      setNotice('Could not unlock — wrong passphrase?');
    } finally {
      setPassphrase(''); // 🔒 clear either way
      setBusy(false);
    }
  }, [client, onUnlocked, passkey, passphrase, setNotice]);

  return (
    <Screen
      title="Welcome back"
      subtitle={canPasskey ? 'Unlock with your passkey to continue.' : 'Unlock to continue.'}
      footer={
        <div className="row">
          {/* 🔒 The lock state, as a badge rather than debug text. The e2e still asserts it. */}
          <Badge data-testid="lockstate" tone="warn">
            Locked
          </Badge>
        </div>
      }
    >
      <div className="stack">
        {canPasskey && (
          <>
            <Button data-testid="unlock-passkey" disabled={busy} onClick={() => void onPasskey()}>
              Unlock with passkey
            </Button>
            <Or />
          </>
        )}

        <Field
          data-testid="passphrase"
          id="passphrase"
          label={canPasskey ? 'Passphrase' : undefined}
          type="password"
          placeholder="Passphrase"
          autoComplete="current-password"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && passphrase && !busy) {
              void onPassphrase();
            }
          }}
        />
        <Button
          data-testid="unlock-passphrase"
          variant={canPasskey ? 'secondary' : 'primary'}
          disabled={busy || !passphrase}
          onClick={() => void onPassphrase()}
        >
          {busy ? 'Unlocking…' : 'Unlock with passphrase'}
        </Button>

        <Notice text={notice} tone="danger" />
      </div>
    </Screen>
  );
}
