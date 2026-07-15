/**
 * Transaction pipeline types (architecture.md §5, task 1.5.3/1.5.5).
 * 🔒 All value/amount math is `bigint`. Floating point is banned in value math (rules.md §1) —
 * a rounding error here loses money.
 */
import type { ChainId } from '../chains/registry';

/**
 * A concrete, ready-to-sign EVM transaction. Every field is fixed by the time this exists — the
 * popup has already fetched the nonce, gas, and fee. The WORKER receives this, checks the chainId
 * against the sign allowlist, and turns it into a signed rawTx (it never fetches anything itself).
 *
 * 🔒 `chainId` is load-bearing: it is what the worker's allowlist keys off. A digest alone (the old
 * SignRequest) could not carry it, so "the worker must reject ETH/Polygon" was unenforceable.
 */
export interface TxIntent {
  readonly chainId: ChainId;
  /** Checksummed recipient (EIP-55). For a contract call, the contract address. */
  readonly to: string;
  /** Native value in wei. 0 for a pure contract call. */
  readonly value: bigint;
  /** Calldata hex ("0x" for a plain native transfer). */
  readonly data: string;
  readonly nonce: number;
  readonly gasLimit: bigint;
  /** Legacy type-0 pricing. BSC public nodes support this universally; 1559 is spotty. */
  readonly gasPrice: bigint;
}

/**
 * What the worker is asked to sign. `chainId` accompanies the digest so the worker can enforce the
 * sign allowlist on something it can actually read (task 1.5.3). `SignatureBundle` (the return) is
 * an ARRAY from day one — ADR-005 — so hybrid ML-DSA adds a bundle entry with no call-site change.
 */
export interface SignRequest {
  readonly accountIndex: number;
  readonly chainId: ChainId;
  readonly digest: Uint8Array;
}

/** The public result of signing: a broadcast-ready raw transaction and its hash. No secrets. */
export interface SignedTx {
  readonly rawTx: string;
  readonly hash: string;
}
