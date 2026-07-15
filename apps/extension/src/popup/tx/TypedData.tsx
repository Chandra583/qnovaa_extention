/**
 * EIP-712 typed-data display (phases.md 1.5.5.4). Renders structured typed data in a
 * human-readable tree so a user can see exactly what a signature would authorise.
 *
 * 🔒 Built NOW, wired LATER. There is no dApp/EIP-1193 provider in the MVP (decision E), so nothing
 * requests a typed-data signature yet — this is the display slot the architecture reserves so that
 * when WalletConnect lands (Phase 2), the same preview/simulation discipline applies to typed data
 * with no redesign. It renders; it does not sign.
 */
import type { ReactElement } from 'react';

/** The EIP-712 payload shape (domain + primaryType + the message tree). */
export interface TypedData {
  readonly domain: Record<string, unknown>;
  readonly primaryType: string;
  readonly message: Record<string, unknown>;
}

function renderValue(value: unknown): ReactElement {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return <TypedTree data={value as Record<string, unknown>} />;
  }
  if (Array.isArray(value)) {
    return (
      <ul className="td-list">
        {value.map((v, i) => (
          <li key={i}>{renderValue(v)}</li>
        ))}
      </ul>
    );
  }
  return <span className="mono td-val">{String(value)}</span>;
}

function TypedTree({ data }: { data: Record<string, unknown> }): ReactElement {
  return (
    <dl className="td-tree">
      {Object.entries(data).map(([key, value]) => (
        <div key={key} className="td-row">
          <dt className="td-key">{key}</dt>
          <dd className="td-value">{renderValue(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function TypedDataView({ data }: { data: TypedData }): ReactElement {
  return (
    <div className="td" data-testid="typed-data">
      <div className="kv">
        <span>Type</span>
        <strong>{data.primaryType}</strong>
      </div>
      <p className="label" style={{ marginTop: 10 }}>
        Domain
      </p>
      <TypedTree data={data.domain} />
      <p className="label" style={{ marginTop: 10 }}>
        Message
      </p>
      <TypedTree data={data.message} />
    </div>
  );
}
