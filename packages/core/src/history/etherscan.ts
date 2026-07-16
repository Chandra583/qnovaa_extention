/**
 * Etherscan V2 history client (task 1.5.7). Hand-written over `fetch` for the same reason as
 * `rpc/transport.ts`: what leaves the wallet must be visible in one small file, or it is not
 * auditable.
 *
 * 🔒 WHAT WE SEND, EXHAUSTIVELY:
 *   GET https://api.etherscan.io/v2/api
 *       ?chainid=<n>&module=account&action=txlist&address=<addr>
 *       &startblock=0&endblock=99999999&page=1&offset=<limit>&sort=desc
 *       &apikey=<THE USER'S OWN KEY — QNovaa ships none>
 *   headers: NONE. No body (it is a GET). credentials: 'omit'. cache: 'no-store'.
 *
 * Nothing else. No client id, no wallet version, no telemetry, no cookies. A negative test
 * asserts the header set is EMPTY — a tighter bar than the RPC transport's one header, because
 * a GET needs no content-type. Do not add a header here.
 *
 * 🔒 ON THE KEY IN THE QUERY STRING: rules.md §1 bans key material in URL params. An Etherscan
 * key is not key material (PD1 enumerates that set; a rate-limit token is not in it), and
 * Etherscan offers no header auth — the query string is the only mechanism it accepts. See
 * SECURITY.md A8.
 *
 * 🔒 ON DECISION D ("no API keys in client code"): that rule holds exactly. QNovaa ships NO key.
 * There is no default, no `VITE_` var, and no `.env.example` line — the key is supplied by the
 * user at runtime and is user data, not client code. See ADR-018.
 */
import type { ChainId } from '../chains/registry';
import type { FetchLike } from '../rpc/transport';
import { HistoryError } from './errors';
import type { HistoryProvider, HistoryQuery, HistoryTx, TxDirection } from './types';

/** The V2 unified endpoint — one host, chain selected by `chainid`. */
const ETHERSCAN_V2_URL = 'https://api.etherscan.io/v2/api';

/**
 * Chains this index serves. Verified 2026-07-16 against the keyless `/v2/chainlist`:
 * 1 Ethereum · 56 BNB Smart Chain · 97 BNB Smart Chain Testnet · 137 Polygon.
 * 97 matters most — it is `DEFAULT_CHAIN_ID`, so without it the feature would be dead on
 * arrival for every default user.
 */
const HISTORY_CHAINS: ReadonlySet<number> = new Set<number>([1, 56, 97, 137]);

const DEFAULT_TIMEOUT_MS = 10_000;

/** Etherscan's "no rows" reply is a `status:'0'`, NOT an error. Every fresh wallet hits it. */
const NO_TRANSACTIONS = 'no transactions found';

/**
 * Which way the value moved, relative to `self`. All three are lowercased before comparing —
 * the caller may hold a checksummed address while the explorer returns lowercase, and an
 * address that differs only in case is the same address.
 */
export function deriveDirection(from: string, to: string, self: string): TxDirection {
  const me = self.toLowerCase();
  const src = from.toLowerCase();
  const dst = to.toLowerCase();
  if (src === me && dst === me) {
    return 'self';
  }
  // A contract creation has no recipient; it can only be something we sent.
  if (dst === '') {
    return 'out';
  }
  return dst === me ? 'in' : 'out';
}

/** One row as Etherscan reports it. Every field arrives as a string; none can be trusted. */
interface RawRow {
  readonly hash?: unknown;
  readonly from?: unknown;
  readonly to?: unknown;
  readonly value?: unknown;
  readonly nonce?: unknown;
  readonly blockNumber?: unknown;
  readonly timeStamp?: unknown;
  readonly isError?: unknown;
}

interface RawEnvelope {
  readonly status?: unknown;
  readonly message?: unknown;
  readonly result?: unknown;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/** Parses a decimal string to a safe integer, or null. Etherscan sends every number as a string. */
function asInt(value: unknown): number | null {
  const text = asString(value);
  if (text === null || text.trim() === '') {
    return null;
  }
  const n = Number(text);
  return Number.isSafeInteger(n) ? n : null;
}

function parseRow(raw: RawRow, self: string, chainId: ChainId): HistoryTx | null {
  const hash = asString(raw.hash);
  const from = asString(raw.from);
  const value = asString(raw.value);
  // `to` is legitimately '' for a contract creation, so it must be present but MAY be empty.
  const to = asString(raw.to);
  const nonce = asInt(raw.nonce);
  const blockNumber = asInt(raw.blockNumber);
  const timeStampSec = asInt(raw.timeStamp);

  if (hash === null || from === null || to === null || value === null) {
    return null;
  }
  if (nonce === null || blockNumber === null || timeStampSec === null) {
    return null;
  }

  let valueWei: bigint;
  try {
    valueWei = BigInt(value);
  } catch {
    return null;
  }

  return {
    hash,
    chainId,
    from: from.toLowerCase(),
    to: to.toLowerCase(),
    valueWei,
    nonce,
    blockNumber,
    timestampMs: timeStampSec * 1000,
    direction: deriveDirection(from, to, self),
    // 🔒 `isError` and not `txreceipt_status`: the latter is empty on pre-Byzantium rows, so
    // reading it would silently mark old transactions as failed.
    status: asString(raw.isError) === '1' ? 'failed' : 'confirmed',
  };
}

/**
 * Turns one Etherscan envelope into rows.
 * Throws `HistoryError` for anything we cannot trust — never a raw string, never their `message`.
 */
export function parseTxList(payload: unknown, address: string, chainId: ChainId): readonly HistoryTx[] {
  if (payload === null || typeof payload !== 'object') {
    throw new HistoryError('malformed', 'the explorer sent a response we could not read');
  }
  const envelope = payload as RawEnvelope;
  const result = envelope.result;

  if (asString(envelope.status) === '1' && Array.isArray(result)) {
    const rows: HistoryTx[] = [];
    for (const item of result as readonly unknown[]) {
      if (item === null || typeof item !== 'object') {
        throw new HistoryError('malformed', 'the explorer sent a response we could not read');
      }
      const row = parseRow(item as RawRow, address, chainId);
      if (row === null) {
        throw new HistoryError('malformed', 'the explorer sent a response we could not read');
      }
      rows.push(row);
    }
    return rows;
  }

  // Everything below is a status:'0'. The text lives in `message`, or in `result` when the
  // failure is key-shaped — check both rather than guess which.
  const note = `${asString(envelope.message) ?? ''} ${asString(result) ?? ''}`.toLowerCase();

  // 🔒 An empty history is a SUCCESS. Every brand-new wallet returns this, and treating it as
  // an error would greet each first-time user with a red notice on a wallet that works.
  if (note.includes(NO_TRANSACTIONS)) {
    return [];
  }
  if (note.includes('invalid api key') || note.includes('missing/invalid api key')) {
    throw new HistoryError('bad-key', 'the explorer rejected this API key');
  }
  if (note.includes('rate limit') || note.includes('max calls per sec') || note.includes('too many')) {
    throw new HistoryError('rate-limited', 'the explorer is rate-limiting this key');
  }
  throw new HistoryError('malformed', 'the explorer sent a response we could not read');
}

/** Construction options. `baseUrl` exists for tests only — the shell never sets it. */
export interface EtherscanOptions {
  /** 🔒 The USER'S key. QNovaa has none to pass here. */
  readonly apiKey: string;
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
  readonly baseUrl?: string;
}

/** Etherscan V2 implementation of `HistoryProvider`. Native transfers only (see 1.5.8). */
export class EtherscanHistoryProvider implements HistoryProvider {
  readonly chainId: ChainId;
  readonly #apiKey: string;
  readonly #fetch: FetchLike;
  readonly #timeoutMs: number;
  readonly #baseUrl: string;

  constructor(chainId: ChainId, options: EtherscanOptions) {
    // 🔒 Fail before the constructor returns — an unsupported chain must never reach the
    // network, so there is no object in existence that could send that request.
    if (!HISTORY_CHAINS.has(chainId)) {
      throw new HistoryError('unsupported-chain', 'no transfer history is available for this chain');
    }
    this.chainId = chainId;
    this.#apiKey = options.apiKey;
    this.#fetch = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#baseUrl = options.baseUrl ?? ETHERSCAN_V2_URL;
  }

  async listNativeTransfers(query: HistoryQuery): Promise<readonly HistoryTx[]> {
    if (this.#apiKey === '') {
      // 🔒 Never reaches the network. The shell gates on this too; this is the backstop.
      throw new HistoryError('no-key', 'add your Etherscan API key to see incoming transfers');
    }

    const params = new URLSearchParams({
      chainid: String(query.chainId),
      module: 'account',
      action: 'txlist',
      address: query.address,
      startblock: '0',
      endblock: '99999999',
      page: '1',
      offset: String(query.limit),
      sort: 'desc',
      apikey: this.#apiKey,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, this.#timeoutMs);

    let response: Response;
    try {
      response = await this.#fetch(`${this.#baseUrl}?${params.toString()}`, {
        method: 'GET',
        // 🔒 THE COMPLETE HEADER SET: none. A GET needs no content-type, and anything added
        // here leaks something. See the file header.
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      });
    } catch {
      // 🔒 Swallow the cause deliberately: a fetch error stringifies the URL, and the URL
      // carries the key. Nothing from that exception may reach the caller.
      throw new HistoryError('unavailable', "couldn't reach the explorer");
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      if (response.status === 429) {
        throw new HistoryError('rate-limited', 'the explorer is rate-limiting this key');
      }
      throw new HistoryError('unavailable', "couldn't reach the explorer");
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new HistoryError('malformed', 'the explorer sent a response we could not read');
    }
    return parseTxList(payload, query.address, query.chainId);
  }
}
