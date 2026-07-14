/**
 * Unlock screen (phases.md 1.3.4, decision B: re-auth on every popup open).
 * Passkey first when a PRF credential is enrolled; the passphrase is always available as the
 * recovery path (rules.md §3 Auth). 🔒 The passphrase lives in transient state only.
 */
import { useCallback, useState, type ReactElement } from 'react';
import type { VaultClient } from '../vault/client';
import { assertPasskeyGate, prfCredential, type PasskeyMeta } from '../auth/webauthn';
import { Notice, S, Screen } from '../ui';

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
        setNotice('no passkey wrap for this vault — use your passphrase');
        return;
      }
      const credential = await prfCredential(passkey.credentialId, salt);
      onUnlocked((await client.unlock(credential)).address);
    } catch {
      setNotice('passkey cancelled — use your passphrase');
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
      setNotice('could not unlock — wrong passphrase?');
    } finally {
      setPassphrase(''); // 🔒 clear either way
      setBusy(false);
    }
  }, [client, onUnlocked, passkey, passphrase, setNotice]);

  return (
    <Screen title="QNovaa" subtitle="locked">
      <p data-testid="lockstate" style={S.note}>
        vault: locked
      </p>
      {canPasskey && (
        <button
          data-testid="unlock-passkey"
          type="button"
          disabled={busy}
          onClick={() => void onPasskey()}
          style={{ ...S.primary, marginBottom: 10 }}
        >
          Unlock with passkey
        </button>
      )}
      <input
        data-testid="passphrase"
        type="password"
        placeholder="passphrase"
        value={passphrase}
        onChange={(e) => setPassphrase(e.target.value)}
        style={S.input}
      />
      <button
        data-testid="unlock-passphrase"
        type="button"
        disabled={busy || !passphrase}
        onClick={() => void onPassphrase()}
        style={S.primary}
      >
        {busy ? 'unlocking…' : 'Unlock with passphrase'}
      </button>
      <Notice text={notice} />
    </Screen>
  );
}
