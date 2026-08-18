/**
 * RpcProvider — per-chain RPC access with ordered failover (architecture.md §6, task 1.5.1).
 * 🔒 rules.md: ALL RPC access goes through this abstraction; no URLs in components.
 *
 * 🔒 WHERE THIS RUNS — this matters (ADR-014). RPC lives on the MAIN THREAD, never inside the
 * crypto worker. The worker has no network access at all today, and that is a real security
 * property: a compromised worker cannot exfiltrate key material because it has nowhere to send
 * it. Giving the vault a network client would destroy that for no benefit — every value on this
 * interface is PUBLIC (balances, gas, nonces, receipts, already-signed broadcast payloads).
 * Do not "tidy" RPC into the worker.
 *
 * 🔒 All on-chain values are `bigint`. Floating point is banned in value math (rules.md §1).
 */
import type { ChainId } from '../chains/registry';

/** RPC configuration for one chain, derived from the chain registry. */
export interface ChainRpcConfig {
  readonly chainId: ChainId;
  /** Ordered failover list (official → publicnode → …). */
  readonly urls: readonly string[];
}

/** A read-only call / gas-estimation request. Values are bigint — never numbers. */
export interface CallRequest {
  readonly to: string;
  readonly from?: string;
  readonly data?: string;
  readonly value?: bigint;
}

/** EIP-1559 fields where the chain supports them; legacy `gasPrice` otherwise. */
export interface FeeData {
  readonly gasPrice: bigint | null;
  readonly maxFeePerGas: bigint | null;
  readonly maxPriorityFeePerGas: bigint | null;
}

/** A mined transaction's outcome. `status` 1 = success, 0 = reverted on-chain. */
export interface TxReceipt {
  readonly hash: string;
  readonly status: 0 | 1;
  readonly blockNumber: number;
  readonly gasUsed: bigint;
}

/** Which block a read is against. `pending` includes mempool txs (nonce reads). */
export type BlockTag = 'latest' | 'pending';

/**
 * One chain's RPC surface. Deliberately small: only what the wallet actually needs.
 * Every implementation MUST be failover-capable and MUST NOT send identifying data.
 */
export interface RpcProvider {
  readonly chainId: ChainId;
  /** Native balance in wei. */
  getBalance(address: string, block?: BlockTag): Promise<bigint>;
  /** Nonce. 🔒 Send flows use `pending` and reconcile against the local ledger (rules.md). */
  getTransactionCount(address: string, block?: BlockTag): Promise<number>;
  /** Read-only execution. Throws `RpcRevertError` (with the decoded reason) when it reverts. */
  call(request: CallRequest, block?: BlockTag): Promise<string>;
  /**
   * Deployed bytecode at `address`, or `'0x'` when there is none.
   *
   * 🔒 `'0x'` is the load-bearing answer, not an error case: it is how an EOA — or a
   * self-destructed contract — is told apart from a real token before we trust anything it
   * "returns". A call to an address with no code SUCCEEDS and yields empty data, so without this
   * check a plain wallet address decodes as a token with garbage metadata.
   */
  getCode(address: string, block?: BlockTag): Promise<string>;
  /** Gas estimate. Also throws `RpcRevertError` when the transaction would revert. */
  estimateGas(request: CallRequest): Promise<bigint>;
  /** Current fee data (EIP-1559 where available, else legacy gasPrice). */
  getFeeData(): Promise<FeeData>;
  /** Broadcasts an already-signed raw transaction; resolves to its hash. */
  sendRawTransaction(rawTx: string): Promise<string>;
  /** Receipt, or null while still pending / unknown. */
  getTransactionReceipt(hash: string): Promise<TxReceipt | null>;
}
