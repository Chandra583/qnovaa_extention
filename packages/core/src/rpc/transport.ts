/**
 * JSON-RPC transport (task 1.5.1). Deliberately hand-written over `fetch` rather than wrapped
 * around a library provider, because 🔒 phases.md 1.5.1.2 requires that NO user-identifying data
 * leaves the wallet, and that is only auditable if the exact bytes on the wire are visible here.
 *
 * 🔒 WHAT WE SEND, EXHAUSTIVELY:
 *   POST <url>
 *   content-type: application/json
 *   {"jsonrpc":"2.0","id":<n>,"method":<m>,"params":[...]}
 *
 * NOTHING else. No API key, no auth header, no `origin`/`referer` we control, no user-agent
 * override, no client identifier, no wallet version, no telemetry, no cookies
 * (`credentials: 'omit'`), no cache keys. A public RPC endpoint is an untrusted observer: it
 * already learns our IP and the addresses we ask about — it must learn nothing more.
 * A negative test asserts this header set exactly. Do not add a header here.
 */
import { RpcCallError, RpcRevertError } from './errors';

/** A single JSON-RPC 2.0 request body. */
interface JsonRpcRequest {
  readonly jsonrpc: '2.0';
  readonly id: number;
  readonly method: string;
  readonly params: readonly unknown[];
}

interface JsonRpcError {
  readonly code: number;
  readonly message: string;
  /** Some nodes attach revert data here (geth: `data`, others nest it). */
  readonly data?: unknown;
}

interface JsonRpcResponse {
  readonly jsonrpc?: string;
  readonly id?: number;
  readonly result?: unknown;
  readonly error?: JsonRpcError;
}

/** Injectable for tests; defaults to the platform `fetch`. */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** Standard JSON-RPC error code for "execution reverted" (geth and compatibles). */
const EXECUTION_REVERTED = 3;

/** ABI selector for the canonical `Error(string)` revert. */
const ERROR_STRING_SELECTOR = '0x08c379a0';

/**
 * Decodes a standard `Error(string)` revert payload without pulling in an ABI coder.
 * Layout: selector(4) | offset(32) | length(32) | utf8 bytes (padded).
 * Returns null for custom errors / empty reverts — the caller keeps the raw data.
 */
export function decodeRevertReason(data: unknown): string | null {
  if (typeof data !== 'string' || !data.startsWith(ERROR_STRING_SELECTOR)) {
    return null;
  }
  const body = data.slice(ERROR_STRING_SELECTOR.length);
  if (body.length < 128) {
    return null;
  }
  const length = Number.parseInt(body.slice(64, 128), 16);
  if (!Number.isSafeInteger(length) || length === 0) {
    return null;
  }
  const hex = body.slice(128, 128 + length * 2);
  if (hex.length < length * 2) {
    return null;
  }
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  try {
    return new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

/** Digs the revert payload out of the several shapes nodes use for it. */
function extractRevertData(error: JsonRpcError): string | null {
  const { data } = error;
  if (typeof data === 'string') {
    return data;
  }
  if (data !== null && typeof data === 'object' && 'data' in data) {
    const nested = (data as { data: unknown }).data;
    return typeof nested === 'string' ? nested : null;
  }
  return null;
}

let nextId = 1;

/**
 * Performs ONE JSON-RPC call against ONE endpoint. Throws on transport failure (so the caller
 * can rotate), `RpcRevertError` when the node says the tx reverts, `RpcCallError` otherwise.
 */
export async function jsonRpcCall(
  url: string,
  method: string,
  params: readonly unknown[],
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<unknown> {
  const body: JsonRpcRequest = { jsonrpc: '2.0', id: nextId++, method, params };
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      // 🔒 THE COMPLETE HEADER SET. Adding to it leaks something. See the file header.
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit', // 🔒 never send cookies to an RPC endpoint
      cache: 'no-store',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    // Transport-level failure → the caller rotates to the next endpoint.
    throw new Error(`rpc http ${String(response.status)}`);
  }

  const payload = (await response.json()) as JsonRpcResponse;
  if (payload.error) {
    const { code, message } = payload.error;
    if (code === EXECUTION_REVERTED) {
      const data = extractRevertData(payload.error);
      throw new RpcRevertError(decodeRevertReason(data) ?? decodeRevertReason(message), data);
    }
    // 🔒 typed, not a raw string thrown at the UI
    throw new RpcCallError(code, message);
  }
  return payload.result;
}
