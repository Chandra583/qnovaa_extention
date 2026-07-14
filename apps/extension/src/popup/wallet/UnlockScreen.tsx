/**
 * Unlock screen (phases.md 1.3.4, decision B: re-auth on every popup open).
 * Passkey first when a PRF credential is enrolled; the passphrase is ALWAYS available as the
 * recovery path (rules.md §3 Auth). 🔒 The passphrase lives in transient state only.
 *
 * 🔒 IT MUST BE POSSIBLE TO RESET FROM HERE. Wipe used to live only on the unlocked wallet
 * screen, which meant a user who forgot their passphrase — or whose envelope became unopenable
 * after a format change (ADR-010) — was permanently locked out of their own UI with no way
 * forward but DevTools. A recovery path that requires you to already be recovered is not a
 * recovery path. The reset below is deliberately blunt about what it destroys, and exists
 * precisely for the user who still holds their 12 words and needs to re-import.
 */
import { useCallback, useState, type ReactElement } from 'react';
import type { VaultClient } from '../vault/client';
import { assertPasskeyGate, prfCredential, type PasskeyMeta } from '../auth/webauthn';
import { Alert, Badge, Button, Field, Notice, Or, Screen } from '../ui';

const CONFIRM_WORD = 'RESET';

interface Props {
  readonly client: VaultClient;
  readonly passkey: PasskeyMeta | null;
  readonly onUnlocked: (address: string) => void;
  readonly onReset: () => void;
  readonly notice: string | null;
  readonly setNotice: (value: string | null) => void;
}

export function UnlockScreen({
  client,
  passkey,
  onUnlocked,
  onReset,
  notice,
  setNotice,
}: Props): ReactElement {
  const [passphrase, setPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [typed, setTyped] = useState('');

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
      setNotice('Could not unlock. Check your passphrase, or reset and re-import your phrase.');
    } finally {
      setPassphrase(''); // 🔒 clear either way
      setBusy(false);
    }
  }, [client, onUnlocked, passkey, passphrase, setNotice]);

  const onWipe = useCallback(async (): Promise<void> => {
    setBusy(true);
    try {
      await client.wipe();
      await client.lock();
      onReset();
    } catch {
      setNotice('Could not reset the wallet.');
    } finally {
      setBusy(false);
    }
  }, [client, onReset, setNotice]);

  if (resetting) {
    return (
      <Screen
        title="Reset this wallet"
        subtitle="This is the way out if you cannot unlock."
        footer={
          <Button
            variant="ghost"
            onClick={() => {
              setResetting(false);
              setTyped('');
            }}
          >
            Back to unlock
          </Button>
        }
      >
        <div className="stack">
          <Alert tone="danger">
            <strong>This erases the wallet from this device.</strong> The only way back in is your
            12-word recovery phrase. If you do not have it written down, the keys are gone — nobody,
            including us, can bring them back.
          </Alert>
          <Field
            data-testid="reset-confirm"
            id="reset-confirm"
            label={`Type ${CONFIRM_WORD} to confirm`}
            type="text"
            autoComplete="off"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
          <Button
            variant="danger"
            data-testid="reset-go"
            disabled={busy || typed !== CONFIRM_WORD}
            onClick={() => void onWipe()}
          >
            {busy ? 'Erasing…' : 'Erase and start over'}
          </Button>
          <Notice text={notice} tone="danger" />
        </div>
      </Screen>
    );
  }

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

        {/* 🔒 The way out. Without this, a user who cannot unlock has no path forward at all. */}
        <Button
          variant="ghost"
          data-testid="reset"
          onClick={() => {
            setNotice(null); // don't drag the unlock error onto the reset screen
            setResetting(true);
          }}
        >
          Can&apos;t unlock? Reset wallet
        </Button>
      </div>
    </Screen>
  );
}
