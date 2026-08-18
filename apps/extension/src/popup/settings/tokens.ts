/**
 * Persisted per-chain token list (user's Send-screen asset chips).
 *
 * WHY THIS EXISTS: the Send flow seeds its asset chips from the CURATED list (`curatedTokens`),
 * which is empty on testnet by design. A token the user adds by address was, until now, held only
 * in React state — it vanished on popup close or a network switch, so the user had to re-paste the
 * contract every single time. This module makes an added token STICK as a default chip, per chain.
 *
 * 🔒 NO ADDRESS IS INVENTED HERE. Nothing seeds this store; every entry originated from the user
 * pasting a contract address that `fetchToken` then read from chain (symbol/decimals are the
 * chain's, never a pasted string). This module only remembers what the user already confirmed.
 *
 * 🔒 PLAINTEXT IS CORRECT (not a PD2 violation). Token addresses, symbols, and decimals are PUBLIC
 * chain data — the same class as the pending-tx ledger (`tx/ledger.ts`), which is also plaintext.
 * No key material passes through here, and none may ever be added.
 *
 * 🔒 READING NEVER WRITES, and reading VALIDATES. A stored address decides where a send goes, so a
 * malformed or tampered entry is DROPPED on read, never surfaced as a selectable chip. A corrupt
 * blob fails closed to an empty list — the user loses a convenience, never their funds.
 */
import {
  MAX_DECIMALS,
  MAX_SYMBOL_LENGTH,
  checksumAddress,
  type StorageAdapter,
  type TokenInfo,
} from '@qnovaa/core';
import type { ActiveChainId } from './network';

const TOKENS_KEY = 'qnovaa.tokens.v1';

// 🔒 Bounds come from core's shared module (1.11.2). They used to be literals duplicated here,
// in `core/tx/tokens.ts` and in `core/history/etherscan.ts` — three copies of one rule, so a
// tightened bound in one place left the others open. `symbol()` is attacker-controlled, and the
// loosest copy is the one that ships.

/** The whole store: token lists keyed by chain id (as a string, since JSON object keys are strings). */
type StoredTokens = Record<string, unknown>;

/**
 * Validates ONE stored entry into a trustworthy `TokenInfo`, or returns null to drop it.
 * 🔒 The address is re-checksummed (EIP-55) — a corrupted or lowercased-but-tampered address throws
 * and is dropped, never rendered as a chip that would send funds to the wrong contract.
 */
function parseEntry(raw: unknown): TokenInfo | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const value = raw as Partial<Record<keyof TokenInfo, unknown>>;
  const { address, symbol, name, decimals } = value;

  if (typeof address !== 'string' || typeof symbol !== 'string' || typeof decimals !== 'number') {
    return null;
  }
  if (symbol === '' || symbol.length > MAX_SYMBOL_LENGTH) {
    return null;
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_DECIMALS) {
    return null;
  }

  let checksummed: string;
  try {
    checksummed = checksumAddress(address); // 🔒 EIP-55; throws on a bad/tampered address
  } catch {
    return null;
  }

  return {
    address: checksummed,
    symbol,
    // `name` is cosmetic (never used in value math); tolerate a missing one rather than drop.
    name: typeof name === 'string' ? name : symbol,
    decimals,
  };
}

function readAll(raw: string | null): StoredTokens {
  if (raw === null) {
    return {};
  }
  try {
    const value = JSON.parse(raw) as unknown;
    // 🔒 Fail closed: a corrupt blob is an empty store, never a throw the caller must remember to catch.
    return value !== null && typeof value === 'object' ? (value as StoredTokens) : {};
  } catch {
    return {};
  }
}

/**
 * 🔒 Pure read — never writes, not even to persist a default (there is no default). Returns the
 * validated tokens the user has added on `chainId`, newest last. Invalid entries are dropped.
 */
export async function readTokens(storage: StorageAdapter, chainId: ActiveChainId): Promise<TokenInfo[]> {
  const all = readAll(await storage.get(TOKENS_KEY));
  const list = all[String(chainId)];
  if (!Array.isArray(list)) {
    return [];
  }
  const tokens: TokenInfo[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const token = parseEntry(item);
    if (token === null) {
      continue;
    }
    // Defence against a duplicated stored entry (case-insensitive) — one chip per contract.
    const key = token.address.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    tokens.push(token);
  }
  return tokens;
}

/**
 * Persists a token onto `chainId`'s list. Idempotent: adding an address already present (any case)
 * is a no-op, so it can be called freely after every successful `fetchToken`.
 */
export async function addToken(
  storage: StorageAdapter,
  chainId: ActiveChainId,
  token: TokenInfo,
): Promise<void> {
  const raw = await storage.get(TOKENS_KEY);
  const all = readAll(raw);
  const existing = await readTokens(storage, chainId);
  if (existing.some((t) => t.address.toLowerCase() === token.address.toLowerCase())) {
    return;
  }
  all[String(chainId)] = [...existing, token];
  await storage.set(TOKENS_KEY, JSON.stringify(all));
}

/**
 * Removes ONE token from `chainId`'s list. Idempotent: removing an address that is not there is a
 * no-op, so a double-tap cannot fail.
 *
 * 🔒 A user who imported a token by address must be able to un-import it. Without this the only
 * escape from a scam token sitting in your list next to real holdings was to wipe the wallet —
 * which is not a remedy anyone should be pushed toward. Matching is case-insensitive because the
 * stored form is checksummed and a caller may hold either casing.
 */
export async function removeToken(
  storage: StorageAdapter,
  chainId: ActiveChainId,
  address: string,
): Promise<void> {
  const raw = await storage.get(TOKENS_KEY);
  if (raw === null) {
    return;
  }
  const all = readAll(raw);
  const target = address.toLowerCase();
  const remaining = (await readTokens(storage, chainId)).filter(
    (t) => t.address.toLowerCase() !== target,
  );
  all[String(chainId)] = remaining;
  await storage.set(TOKENS_KEY, JSON.stringify(all));
}

/**
 * 🔒 Removes the ENTIRE token store (all chains). Called on wipe: a wiped device must not retain
 * the previous holder's token list — public data, but still their footprint, gone with the vault.
 */
export async function clearTokens(storage: StorageAdapter): Promise<void> {
  await storage.remove(TOKENS_KEY);
}
