/**
 * Transaction assembly (task 1.5.3). Turns a TxIntent into an ethers `Transaction`, and builds
 * ERC-20 calldata for token sends. 🔒 bigint amounts throughout; the ethers `Interface` is the
 * only calldata encoder (no hand-rolled ABI packing).
 */
import { Interface, Transaction, getAddress, parseUnits } from 'ethers';
import type { ChainId } from '../chains/registry';
import type { TxIntent } from './types';

/** Minimal ERC-20 surface the wallet uses. One Interface, reused for encode AND decode. */
export const ERC20 = new Interface([
  'function transfer(address to, uint256 amount) returns (bool)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function transferFrom(address from, address to, uint256 amount) returns (bool)',
  // read-only metadata + balance (task 1.5.4) — used to fetch a custom token's symbol/decimals
  'function balanceOf(address owner) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function name() view returns (string)',
]);

/** Builds an unsigned ethers Transaction from an intent (legacy type-0). */
export function buildTransaction(intent: TxIntent): Transaction {
  return Transaction.from({
    type: 0, // legacy gasPrice — reliable on BSC public nodes
    chainId: intent.chainId,
    to: intent.to,
    value: intent.value,
    data: intent.data,
    nonce: intent.nonce,
    gasLimit: intent.gasLimit,
    gasPrice: intent.gasPrice,
  });
}

/** Native token decimals (BNB/ETH/POL are all 18). */
export const NATIVE_DECIMALS = 18;

/** 🔒 EIP-55 checksum (task 1.5.3.1). Throws on a malformed or bad-checksum address. */
export function checksumAddress(address: string): string {
  return getAddress(address);
}

/** A native BNB transfer intent (no calldata). Amount already in wei. */
export function nativeTransferIntent(
  chainId: ChainId,
  to: string,
  valueWei: bigint,
  nonce: number,
  gasLimit: bigint,
  gasPrice: bigint,
): TxIntent {
  return { chainId, to: getAddress(to), value: valueWei, data: '0x', nonce, gasLimit, gasPrice };
}

/** An ERC-20 `transfer(to, amount)` intent — the tx goes TO the token contract, value 0. */
export function tokenTransferIntent(
  chainId: ChainId,
  token: string,
  to: string,
  amount: bigint,
  nonce: number,
  gasLimit: bigint,
  gasPrice: bigint,
): TxIntent {
  const data = ERC20.encodeFunctionData('transfer', [getAddress(to), amount]);
  return { chainId, to: getAddress(token), value: 0n, data, nonce, gasLimit, gasPrice };
}

/**
 * Parses a human amount ("1.5") into base units for `decimals`, as bigint.
 * 🔒 Goes through ethers `parseUnits` — never `parseFloat * 10**decimals`, which loses precision
 * and is the classic way a wallet sends the wrong amount.
 */
export function parseAmount(human: string, decimals: number): bigint {
  return parseUnits(human, decimals);
}
