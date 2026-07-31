/**
 * Etherscan V2 history client (task 1.5.7). Hand-written over `fetch` for the same reason as
 * `rpc/transport.ts`: what leaves the wallet must be visible in one small file, or it is not
 * auditable.
 *
 * 🔒 WHAT WE SEND, EXHAUSTIVELY:
 *   GET https://api.etherscan.io/v2/api
 *       ?chainid=<n>&module=account&action=<txlist|tokentx>&address=<addr>
 *       &startblock=0&endblock=99999999&page=1&offset=<limit>&sort=desc
 *       &apikey=<THE USER'S OWN KEY — QNovaa ships none>
 *   The two actions (`txlist` = native, `tokentx` = BEP-20, task 1.5.8) differ in ONE query
 *   parameter and in how each row parses; everything else — the URL, the empty header set, the
 *   error mapping — is shared, so there is exactly one place a request can be built.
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
import type { HistoryProvider, HistoryQuery, HistoryTx, TokenTransferTx, TxDirection } from './types';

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
 * 🔒 Upper bound on a token symbol length (task 1.5.8). The symbol comes from an arbitrary contract
 * the sender picked; a real BEP-20 symbol is a handful of characters. A pathological one exists only
 * to break layout or hide intent, so a row whose symbol exceeds this is dropped rather than rendered.
 */
const MAX_SYMBOL_LENGTH = 32;

/** 🔒 A token's decimals must be a sane integer — same guard as `fetchToken` (task 1.5.4). */
const MAX_DECIMALS = 36;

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
 * Reads the shared V2 envelope (task 1.5.7/1.5.8): both `txlist` and `tokentx` wrap their rows in
 * the SAME `{status, message, result}` shape and report the SAME failures the same way. Returns the
 * raw rows array for a success (`status:'1'`), an empty array for the legitimate "no history" case,
 * or throws a mapped `HistoryError`. It never inspects row contents — that is each caller's job,
 * because a native row and a token row are validated differently.
 *
 * 🔒 Throws never carry the explorer's own `message` — only authored copy (rules.md §2).
 */
function envelopeRows(payload: unknown): readonly unknown[] {
  if (payload === null || typeof payload !== 'object') {
    throw new HistoryError('malformed', 'the explorer sent a response we could not read');
  }
  const envelope = payload as RawEnvelope;
  const result = envelope.result;

  if (asString(envelope.status) === '1' && Array.isArray(result)) {
    return result as readonly unknown[];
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

/**
 * Turns one Etherscan `txlist` envelope into native-transfer rows.
 * 🔒 STRICT: a row it cannot fully parse throws `malformed` for the whole response. Native rows
 * carry no attacker-controlled fields — the addresses and value are the tx's own — so an
 * unparseable one means the explorer's contract changed under us, and guessing is worse than failing.
 */
export function parseTxList(payload: unknown, address: string, chainId: ChainId): readonly HistoryTx[] {
  const rows: HistoryTx[] = [];
  for (const item of envelopeRows(payload)) {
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

/** One `tokentx` row. Every field arrives as a string, and the token fields are attacker-chosen. */
interface RawTokenRow extends RawRow {
  readonly contractAddress?: unknown;
  readonly tokenSymbol?: unknown;
  readonly tokenDecimal?: unknown;
}

function parseTokenRow(raw: RawTokenRow, self: string, chainId: ChainId): TokenTransferTx | null {
  const hash = asString(raw.hash);
  const from = asString(raw.from);
  const to = asString(raw.to);
  const value = asString(raw.value);
  const contract = asString(raw.contractAddress);
  const symbol = asString(raw.tokenSymbol);
  const decimals = asInt(raw.tokenDecimal);
  const nonce = asInt(raw.nonce);
  const blockNumber = asInt(raw.blockNumber);
  const timeStampSec = asInt(raw.timeStamp);

  if (hash === null || from === null || to === null || value === null) {
    return null;
  }
  // 🔒 A token transfer without a contract is not a token transfer — drop it. (This is also what
  // makes a native `txlist` row, fed here by a misrouted response, parse to null instead of a fake.)
  if (contract === null || contract === '') {
    return null;
  }
  // 🔒 Bound the untrusted symbol; an out-of-range decimals is not a token we can price safely.
  if (symbol === null || symbol === '' || symbol.length > MAX_SYMBOL_LENGTH) {
    return null;
  }
  if (decimals === null || decimals < 0 || decimals > MAX_DECIMALS) {
    return null;
  }
  if (nonce === null || blockNumber === null || timeStampSec === null) {
    return null;
  }

  let value_: bigint;
  try {
    value_ = BigInt(value);
  } catch {
    return null;
  }

  return {
    hash,
    chainId,
    from: from.toLowerCase(),
    to: to.toLowerCase(),
    value: value_,
    tokenAddress: contract.toLowerCase(),
    tokenSymbol: symbol,
    tokenDecimals: decimals,
    nonce,
    blockNumber,
    timestampMs: timeStampSec * 1000,
    direction: deriveDirection(from, to, self),
    // 🔒 A `tokentx` row IS an emitted `Transfer` event — the tx mined and succeeded. There is no
    // failed row to represent (see the type). `isError` is not even part of this response.
    status: 'confirmed',
  };
}

/**
 * Turns one Etherscan `tokentx` envelope into token-transfer rows (task 1.5.8).
 * 🔒 LENIENT, unlike `parseTxList`: a row it cannot trust is SKIPPED, not thrown. Token rows carry
 * metadata from an arbitrary sender-chosen contract, so one poisoned airdrop row (bad decimals, a
 * 10kB symbol) must not suppress the user's real token history. Envelope-level failures (bad key,
 * rate limit) still throw — those are about the request, not a single row.
 */
export function parseTokenTxList(
  payload: unknown,
  address: string,
  chainId: ChainId,
): readonly TokenTransferTx[] {
  const rows: TokenTransferTx[] = [];
  for (const item of envelopeRows(payload)) {
    if (item === null || typeof item !== 'object') {
      continue;
    }
    const row = parseTokenRow(item as RawTokenRow, address, chainId);
    if (row !== null) {
      rows.push(row);
    }
  }
  return rows;
}

/** Construction options. `baseUrl` points at a proxy when the shell runs in keyless mode. */
export interface EtherscanOptions {
  /** The key. Empty is only valid together with `keyless` (a proxy then injects the real one). */
  readonly apiKey: string;
  /**
   * Keyless (proxy) mode: `baseUrl` is a QNovaa proxy that injects the shared key server-side, so
   * an empty `apiKey` is legitimate and no `apikey` param is sent. Direct-to-Etherscan use leaves
   * this false, where an empty key still fails closed (no keyless request ever hits Etherscan raw).
   *
   * 🔒 INVARIANT: `keyless: true` REQUIRES `baseUrl`. The constructor throws otherwise — keyless
   * without a proxy is a false claim that would suppress the empty-key guard.
   */
  readonly keyless?: boolean;
  readonly fetchImpl?: FetchLike;
  readonly timeoutMs?: number;
  readonly baseUrl?: string;
}

/** Etherscan V2 implementation of `HistoryProvider` — native (`txlist`) and BEP-20 (`tokentx`). */
export class EtherscanHistoryProvider implements HistoryProvider {
  readonly chainId: ChainId;
  readonly #apiKey: string;
  readonly #keyless: boolean;
  readonly #fetch: FetchLike;
  readonly #timeoutMs: number;
  readonly #baseUrl: string;

  constructor(chainId: ChainId, options: EtherscanOptions) {
    // 🔒 Fail before the constructor returns — an unsupported chain must never reach the
    // network, so there is no object in existence that could send that request.
    if (!HISTORY_CHAINS.has(chainId)) {
      throw new HistoryError('unsupported-chain', 'no transfer history is available for this chain');
    }
    // 🔒 `keyless` asserts "a proxy holds the key". Without a proxy `baseUrl` that assertion is
    // false, and it would SUPPRESS the empty-key guard below — sending a keyless request straight
    // to Etherscan, which rejects it as `bad-key` and tells the user to check a key they never
    // entered. Fail at construction, same reason as the chain check above.
    if ((options.keyless ?? false) && options.baseUrl === undefined) {
      throw new HistoryError('no-key', 'keyless mode requires a proxy baseUrl');
    }
    this.chainId = chainId;
    this.#apiKey = options.apiKey;
    this.#keyless = options.keyless ?? false;
    this.#fetch = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.#baseUrl = options.baseUrl ?? ETHERSCAN_V2_URL;
  }

  async listNativeTransfers(query: HistoryQuery): Promise<readonly HistoryTx[]> {
    const payload = await this.#request('txlist', query);
    return parseTxList(payload, query.address, query.chainId);
  }

  async listTokenTransfers(query: HistoryQuery): Promise<readonly TokenTransferTx[]> {
    const payload = await this.#request('tokentx', query);
    return parseTokenTxList(payload, query.address, query.chainId);
  }

  /**
   * The ONE place a request is built (task 1.5.7/1.5.8). `txlist` and `tokentx` differ only in the
   * `action` parameter — everything privacy-critical (the empty header set, `credentials:'omit'`,
   * the abort timeout, the swallow-the-cause error mapping) lives here, once, so it cannot drift
   * between the two endpoints.
   */
  async #request(action: 'txlist' | 'tokentx', query: HistoryQuery): Promise<unknown> {
    if (this.#apiKey === '' && !this.#keyless) {
      // 🔒 Direct-to-Etherscan with no key never reaches the network. The shell gates on this too;
      // this is the backstop. In keyless (proxy) mode the proxy holds the key, so this does not fire.
      throw new HistoryError('no-key', 'add your Etherscan API key to see incoming transfers');
    }

    const params = new URLSearchParams({
      chainid: String(query.chainId),
      module: 'account',
      action,
      address: query.address,
      startblock: '0',
      endblock: '99999999',
      page: '1',
      offset: String(query.limit),
      sort: 'desc',
    });
    // 🔒 Only send our key when we actually have one. In keyless mode the proxy injects it, so the
    // client URL carries no key at all.
    if (this.#apiKey !== '') {
      params.set('apikey', this.#apiKey);
    }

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

    try {
      return await response.json();
    } catch {
      throw new HistoryError('malformed', 'the explorer sent a response we could not read');
    }
  }
}
