/**
 * Receive screen (phases.md 1.5.2): the address as a QR + text, the scheme badge, and the network.
 *
 * 🔒 Reachable only when the wallet is backed up (FR-1.2) — the caller gates it. Copy-to-clipboard
 * IS offered here: an address is PUBLIC. (This is the exact opposite of the mnemonic, whose
 * clipboard ban stands — different data, different rule.)
 *
 * "Descriptor-aware": the scheme badge is decoded from the 4-byte account descriptor, so the day a
 * PQ account (ML-DSA, scheme 0x01) exists, this screen labels it correctly with zero UI changes.
 */
import { useCallback, useMemo, useState, type ReactElement } from 'react';
import { SchemeByte, decodeDescriptor, hexToBytes } from '@qnovaa/core';
import { AddressQr } from '../qr/AddressQr';
import { Alert, Badge, Button, Card, Screen } from '../ui';

/** Human label for a descriptor scheme byte. New schemes render correctly with no other change. */
const SCHEME_LABEL: Record<number, string> = {
  [SchemeByte.Ecdsa]: 'ECDSA',
  [SchemeByte.MlDsa44]: 'ML-DSA-44',
  [SchemeByte.SlhDsa128s]: 'SLH-DSA-128s',
  [SchemeByte.MlKem768]: 'ML-KEM-768',
};

interface Props {
  readonly address: string;
  /** 4-byte account descriptor, hex (e.g. "01000000"). Drives the scheme badge. */
  readonly descriptor: string;
  readonly networkName: string;
  readonly onBack: () => void;
}

export function ReceiveScreen({ address, descriptor, networkName, onBack }: Props): ReactElement {
  const [copied, setCopied] = useState(false);

  const schemeLabel = useMemo(() => {
    try {
      const { scheme } = decodeDescriptor(hexToBytes(descriptor));
      return SCHEME_LABEL[scheme] ?? `scheme 0x${scheme.toString(16).padStart(2, '0')}`;
    } catch {
      return 'ECDSA';
    }
  }, [descriptor]);

  const onCopy = useCallback((): void => {
    void navigator.clipboard.writeText(address).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  }, [address]);

  return (
    <Screen
      title="Receive"
      subtitle={`Scan or copy to receive on ${networkName}.`}
      footer={
        <Button variant="ghost" data-testid="receive-back" onClick={onBack}>
          Back
        </Button>
      }
    >
      <div className="stack" style={{ alignItems: 'center', textAlign: 'center' }}>
        <div className="row" style={{ justifyContent: 'center' }}>
          <Badge data-testid="scheme-badge">{schemeLabel}</Badge>
          <Badge tone="neutral">{networkName}</Badge>
        </div>

        <div className="qr-card">
          <AddressQr address={address} size={196} />
        </div>

        <Card>
          <p data-testid="receive-address" className="address" style={{ textAlign: 'center' }}>
            {address}
          </p>
        </Card>

        <Button data-testid="copy-address" variant="secondary" onClick={onCopy}>
          {copied ? 'Copied ✓' : 'Copy address'}
        </Button>

        {/* 🔒 Cross-chain loss is a real way funds vanish. Say it plainly. */}
        <Alert tone="warn">
          This address is for <strong>{networkName}</strong>. Sending assets from another network
          can lose them permanently.
        </Alert>
      </div>
    </Screen>
  );
}
