/**
 * Human labels for descriptor scheme bytes (architecture.md §4.2).
 *
 * Shared by `ReceiveScreen` — which decodes a *descriptor* — and `PqLabScreen`, which keys off a
 * bundle entry's *scheme byte* directly. Same labels, different input, because PQ Lab has no
 * descriptor: it has no account (ADR-022). That asymmetry is the design, not an oversight.
 */
import { SchemeByte } from '@qnovaa/core';

const SCHEME_LABEL: Record<number, string> = {
  [SchemeByte.Ecdsa]: 'ECDSA',
  [SchemeByte.MlDsa44]: 'ML-DSA-44',
  [SchemeByte.SlhDsa128s]: 'SLH-DSA-128s',
  [SchemeByte.MlKem768]: 'ML-KEM-768',
};

/** Label for a scheme byte; unknown schemes degrade to their hex rather than to a lie. */
export function schemeLabel(scheme: number): string {
  return SCHEME_LABEL[scheme] ?? `scheme 0x${scheme.toString(16).padStart(2, '0')}`;
}
