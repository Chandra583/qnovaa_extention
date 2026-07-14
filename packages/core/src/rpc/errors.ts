/**
 * Typed RPC errors (task 1.5.1).
 * 🔒 rules.md §2: errors surfaced to users are mapped/typed — NEVER a raw RPC string or a
 * stack trace. Raw errors are logged WITHOUT request payloads (a payload can contain an
 * address, an amount, or a whole signed transaction).
 */

/** Every endpoint in the failover list failed. Carries no payload — only how many were tried. */
export class RpcUnavailableError extends Error {
  constructor(
    readonly chainId: number,
    readonly attempts: number,
  ) {
    super(`no RPC endpoint responded for chain ${String(chainId)} (${String(attempts)} tried)`);
    this.name = 'RpcUnavailableError';
  }
}

/** The node answered, but with a JSON-RPC error object. */
export class RpcCallError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
    this.name = 'RpcCallError';
  }
}

/**
 * The transaction would revert. `reason` is the decoded `Error(string)` message when the node
 * returned one — this is what turns "your transaction failed" into something a human can act on
 * (phases.md 1.5.5.1).
 */
export class RpcRevertError extends Error {
  constructor(
    /** Decoded revert reason, or null when the node gave no data. */
    readonly reason: string | null,
    /** Raw revert data (hex), for decoding custom errors later. Public — it's chain output. */
    readonly data: string | null,
  ) {
    super(reason === null ? 'transaction would revert' : `transaction would revert: ${reason}`);
    this.name = 'RpcRevertError';
  }
}
