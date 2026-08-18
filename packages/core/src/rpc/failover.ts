/**
 * FailoverRpcProvider (task 1.5.1.1) — one chain, an ordered list of public endpoints
 * (official → publicnode → llamarpc), rotating on failure.
 *
 * 🔒 WHAT COUNTS AS "FAILURE" IS THE WHOLE DESIGN. We rotate ONLY on transport faults —
 * network error, timeout, HTTP non-2xx, malformed body. We do NOT rotate when the node
 * *answered*: a revert (`RpcRevertError`) or a JSON-RPC error (`RpcCallError`) is a legitimate,
 * correct reply. Retrying a revert against every endpoint in turn would spam three providers,
 * slow the preview to a crawl, and — worst — risk masking the very revert reason the user needs
 * to see before they sign (phases.md 1.5.5.1). A revert is an ANSWER, not an outage.
 *
 * Health: the last endpoint that worked is tried first next time, so a dead primary costs one
 * timeout, not one per call.
 *
 * 🔒 All quantities are `bigint`. Floating point is banned in value math (rules.md §1).
 */
import type { ChainId } from '../chains/registry';
import { RpcUnavailableError, RpcCallError, RpcRevertError } from './errors';
import { jsonRpcCall, type FetchLike } from './transport';
import type {
  BlockTag,
  CallRequest,
  FeeData,
  RpcProvider,
  TxReceipt,
} from './provider';

/** Per-endpoint request deadline. Public endpoints are slow; be patient but not indefinite. */
const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * 🔒 Base delay before rotating to the next endpoint after a transport fault (1.11.3).
 *
 * The rotation loop used to retry instantly, which is the wrong response to the fault it hits most:
 * a 429. Hammering a keyless public endpoint the microsecond it rate-limits us burns the whole URL
 * ring in milliseconds and then reports the chain as unavailable — turning a brief throttle into a
 * blank dashboard. Multicall makes this likelier, not less: fewer, larger requests are exactly what
 * a rate limiter notices.
 *
 * Deliberately small. This is politeness between retries, not a stall — worst case it adds ~450 ms
 * across a three-endpoint ring, against a 10 s per-endpoint timeout.
 */
const DEFAULT_BACKOFF_MS = 150;

/** Resolves after `ms`. Not exported: the only caller is the rotation loop below. */
async function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** JSON-RPC QUANTITY: minimal hex, no leading zeros, `0x0` for zero. */
function toQuantity(value: bigint): string {
  return `0x${value.toString(16)}`;
}

function toBigInt(value: unknown): bigint {
  if (typeof value === 'string') {
    return BigInt(value);
  }
  throw new RpcCallError(-32000, 'malformed rpc result: expected a quantity');
}

function toNumber(value: unknown): number {
  const big = toBigInt(value);
  if (big > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RpcCallError(-32000, 'rpc quantity exceeds safe integer range');
  }
  return Number(big);
}

/** Serializes a CallRequest into JSON-RPC's object shape (bigints → hex quantities). */
function encodeCall(request: CallRequest): Record<string, string> {
  const params: Record<string, string> = { to: request.to };
  if (request.from !== undefined) {
    params['from'] = request.from;
  }
  if (request.data !== undefined) {
    params['data'] = request.data;
  }
  if (request.value !== undefined) {
    params['value'] = toQuantity(request.value);
  }
  return params;
}

export interface FailoverOptions {
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
  /** Base delay between endpoint rotations. 0 disables backoff (tests). */
  readonly backoffMs?: number;
}

export class FailoverRpcProvider implements RpcProvider {
  readonly #urls: readonly string[];
  readonly #fetch: FetchLike;
  readonly #timeoutMs: number;
  readonly #backoffMs: number;
  /** Index of the last endpoint that worked — tried first next time. */
  #healthy = 0;

  constructor(
    readonly chainId: ChainId,
    urls: readonly string[],
    options: FailoverOptions = {},
  ) {
    if (urls.length === 0) {
      throw new RpcUnavailableError(chainId, 0);
    }
    this.#urls = urls;
    this.#fetch = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#backoffMs = options.backoffMs ?? DEFAULT_BACKOFF_MS;
  }

  /** The endpoint currently believed healthy (exposed for tests/diagnostics, never logged). */
  get activeIndex(): number {
    return this.#healthy;
  }

  /**
   * Tries each endpoint in turn, starting from the last known-good one.
   * 🔒 A node that ANSWERS (revert / JSON-RPC error) ends the loop immediately — see header.
   */
  async #send(method: string, params: readonly unknown[]): Promise<unknown> {
    const count = this.#urls.length;
    for (let attempt = 0; attempt < count; attempt++) {
      const index = (this.#healthy + attempt) % count;
      const url = this.#urls[index];
      if (url === undefined) {
        continue;
      }
      try {
        const result = await jsonRpcCall(url, method, params, this.#fetch, this.#timeoutMs);
        this.#healthy = index; // this one works — start here next time
        return result;
      } catch (err) {
        if (err instanceof RpcRevertError || err instanceof RpcCallError) {
          this.#healthy = index; // the endpoint is fine; the ANSWER was an error
          throw err;
        }
        // Transport fault (network / timeout / HTTP / malformed) → rotate, but not instantly.
        // 🔒 Backoff grows per attempt and is skipped after the LAST one: waiting before giving up
        // would delay the failure without ever changing it.
        if (this.#backoffMs > 0 && attempt < count - 1) {
          await delay(this.#backoffMs * 2 ** attempt);
        }
      }
    }
    // 🔒 typed, and carries no request payload (rules.md §2)
    throw new RpcUnavailableError(this.chainId, count);
  }

  async getBalance(address: string, block: BlockTag = 'latest'): Promise<bigint> {
    return toBigInt(await this.#send('eth_getBalance', [address, block]));
  }

  async getTransactionCount(address: string, block: BlockTag = 'pending'): Promise<number> {
    return toNumber(await this.#send('eth_getTransactionCount', [address, block]));
  }

  async call(request: CallRequest, block: BlockTag = 'latest'): Promise<string> {
    const result = await this.#send('eth_call', [encodeCall(request), block]);
    return typeof result === 'string' ? result : '0x';
  }

  async getCode(address: string, block: BlockTag = 'latest'): Promise<string> {
    const result = await this.#send('eth_getCode', [address, block]);
    // 🔒 The lenient fallback is CORRECT here rather than papering over a fault: an address with
    // no contract legitimately answers `'0x'`, and that is precisely the signal callers want.
    return typeof result === 'string' ? result : '0x';
  }

  async estimateGas(request: CallRequest): Promise<bigint> {
    return toBigInt(await this.#send('eth_estimateGas', [encodeCall(request)]));
  }

  /**
   * BSC supports EIP-1559 fields on modern nodes but many public endpoints still answer with
   * legacy pricing only. We ask for both and let the tx builder pick — 🔒 never guess a fee.
   */
  async getFeeData(): Promise<FeeData> {
    const gasPrice = toBigInt(await this.#send('eth_gasPrice', []));
    let maxPriorityFeePerGas: bigint | null;
    try {
      maxPriorityFeePerGas = toBigInt(await this.#send('eth_maxPriorityFeePerGas', []));
    } catch {
      maxPriorityFeePerGas = null; // node has no 1559 support — legacy pricing it is
    }
    const maxFeePerGas = maxPriorityFeePerGas === null ? null : gasPrice * 2n + maxPriorityFeePerGas;
    return { gasPrice, maxFeePerGas, maxPriorityFeePerGas };
  }

  async sendRawTransaction(rawTx: string): Promise<string> {
    const hash = await this.#send('eth_sendRawTransaction', [rawTx]);
    if (typeof hash !== 'string') {
      throw new RpcCallError(-32000, 'malformed rpc result: expected a transaction hash');
    }
    return hash;
  }

  async getTransactionReceipt(hash: string): Promise<TxReceipt | null> {
    const result = await this.#send('eth_getTransactionReceipt', [hash]);
    if (result === null || typeof result !== 'object') {
      return null; // still pending
    }
    const receipt = result as Record<string, unknown>;
    return {
      hash,
      status: toBigInt(receipt['status']) === 1n ? 1 : 0,
      blockNumber: toNumber(receipt['blockNumber']),
      gasUsed: toBigInt(receipt['gasUsed']),
    };
  }
}
