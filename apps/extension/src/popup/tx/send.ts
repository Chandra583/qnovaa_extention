/**
 * Send orchestration (task 1.5.3 + 1.5.5) — main-thread. Ties the RPC layer, the tx engine, and
 * the vault worker together:
 *   prepare  → fetch nonce/gas/fee, build the intent, run Level-1 simulation
 *   send     → SIGN_TX in the worker, broadcast the rawTx, record it pending
 *
 * 🔒 SIMULATION IS NOT OPTIONAL. `send()` refuses an intent that has not been prepared here, and
 * `prepare()` always simulates — there is no code path that reaches `send()` without a verdict
 * (rules.md §1: one path, no bypasses). Signing itself happens in the worker, which independently
 * enforces the chain allowlist.
 */
import {
  Level1Simulator,
  NATIVE_DECIMALS,
  checksumAddress,
  decodeAction,
  nativeTransferIntent,
  parseAmount,
  formatAmount,
  tokenTransferIntent,
  type ChainId,
  type DecodedAction,
  type RpcProvider,
  type SimulationResult,
  type StorageAdapter,
  type TokenInfo,
  type TxIntent,
} from '@qnovaa/core';
import type { VaultClient } from '../vault/client';
import { nextNonce, recordPending } from './ledger';

/** Everything the preview screen needs to render, produced by `prepare`. */
export interface PreparedSend {
  readonly intent: TxIntent;
  readonly action: DecodedAction;
  readonly simulation: SimulationResult;
  /** Max fee in wei = gasLimit × gasPrice. */
  readonly maxFeeWei: bigint;
  /** Human amount + symbol of the asset being sent (native or token) — for the preview. */
  readonly displayAmount: string;
  readonly displaySymbol: string;
}

/** 🔒 A recipient must be a valid, checksummable address (EIP-55). Throws otherwise. */
export function normalizeRecipient(input: string): string {
  return checksumAddress(input.trim()); // throws on a bad address or bad checksum
}

/** Parses a BNB amount string ("0.25") to wei — bigint-exact, never a float. */
export function parseBnb(human: string): bigint {
  return parseAmount(human, NATIVE_DECIMALS);
}

/**
 * Builds + simulates a BEP-20 token transfer (task 1.5.4). 🔒 The amount is scaled by the token's
 * OWN decimals (read from chain), not 18 — a 6-decimal token sent as 18 would move a millionth of
 * the intended value. The tx goes TO the token contract; native value is 0.
 */
export async function prepareTokenSend(
  rpc: RpcProvider,
  storage: StorageAdapter,
  from: string,
  chainId: ChainId,
  token: TokenInfo,
  to: string,
  amountHuman: string,
): Promise<PreparedSend> {
  const recipient = normalizeRecipient(to);
  const amount = parseAmount(amountHuman, token.decimals); // 🔒 token decimals, bigint-exact
  const nonce = await nextNonce(storage, rpc, from, chainId);
  const fee = await rpc.getFeeData();
  const gasPrice = fee.gasPrice ?? 1_000_000_000n;

  const draft = tokenTransferIntent(chainId, token.address, recipient, amount, nonce, 0n, gasPrice);
  // Estimate gas against the real calldata (token transfers vary; 21k is only for native).
  let gasLimit: bigint;
  try {
    gasLimit = await rpc.estimateGas({ from, to: draft.to, data: draft.data, value: 0n });
  } catch {
    gasLimit = 100_000n;
  }
  const intent = tokenTransferIntent(chainId, token.address, recipient, amount, nonce, gasLimit, gasPrice);
  const simulation = await new Level1Simulator(rpc).simulate(intent);
  const action = decodeAction(intent.to, intent.value, intent.data);
  return {
    intent, action, simulation, maxFeeWei: gasLimit * gasPrice,
    displayAmount: formatAmount(amount, token.decimals), displaySymbol: token.symbol,
  };
}

/**
 * Builds + simulates a native BNB send. Fetches nonce/gas/fee from the RPC (public reads).
 * The returned `PreparedSend` is what the preview renders and what `send()` consumes.
 */
export async function prepareNativeSend(
  rpc: RpcProvider,
  storage: StorageAdapter,
  from: string,
  chainId: ChainId,
  to: string,
  valueWei: bigint,
  nativeSymbol: string,
): Promise<PreparedSend> {
  const recipient = normalizeRecipient(to);
  const nonce = await nextNonce(storage, rpc, from, chainId);
  const fee = await rpc.getFeeData();
  const gasPrice = fee.gasPrice ?? 1_000_000_000n;

  // Estimate gas for the real transfer; fall back to the 21k native floor if the node balks.
  let gasLimit: bigint;
  try {
    gasLimit = await rpc.estimateGas({ from, to: recipient, value: valueWei });
  } catch {
    gasLimit = 21_000n;
  }

  const intent = nativeTransferIntent(chainId, recipient, valueWei, nonce, gasLimit, gasPrice);
  const simulation = await new Level1Simulator(rpc).simulate(intent);
  const action = decodeAction(intent.to, intent.value, intent.data);
  return {
    intent, action, simulation, maxFeeWei: gasLimit * gasPrice,
    displayAmount: formatAmount(valueWei, NATIVE_DECIMALS), displaySymbol: nativeSymbol,
  };
}

/** The most a send could cost in fees, so the UI can offer a correct "max" (value = balance − fee). */
export function maxSendableWei(balanceWei: bigint, gasLimit: bigint, gasPrice: bigint): bigint {
  const fee = gasLimit * gasPrice;
  return balanceWei > fee ? balanceWei - fee : 0n;
}

/**
 * Signs (in the worker) and broadcasts a prepared send, then records it in the pending ledger.
 * 🔒 Refuses if simulation didn't pass — a reverting tx never reaches signing.
 */
export async function send(
  client: VaultClient,
  rpc: RpcProvider,
  storage: StorageAdapter,
  from: string,
  accountIndex: number,
  prepared: PreparedSend,
  nowMs: number,
): Promise<string> {
  if (!prepared.simulation.ok) {
    throw new Error('refusing to send a transaction that would revert');
  }
  const { rawTx, hash } = await client.signTx(accountIndex, prepared.intent);
  const broadcastHash = await rpc.sendRawTransaction(rawTx);
  await recordPending(storage, {
    hash: broadcastHash || hash,
    chainId: prepared.intent.chainId,
    from,
    nonce: prepared.intent.nonce,
    to: prepared.intent.to,
    valueWei: prepared.intent.value.toString(),
    label: `${prepared.displayAmount} ${prepared.displaySymbol}`,
    // Gas price is fixed at broadcast (legacy type-0); combined with the receipt's gasUsed at
    // reconcile it yields the fee the activity list shows.
    gasPriceWei: prepared.intent.gasPrice.toString(),
    submittedAt: nowMs,
    status: 'pending',
  });
  return broadcastHash || hash;
}
