/**
 * Calldata decoder (task 1.5.5.2/1.5.5.3). Turns opaque calldata into a plain-language action so
 * the preview can tell the user what they are actually signing — the core defence against
 * drainer dApps and blind approvals.
 *
 * 🔒 UNLIMITED-APPROVAL DETECTION is the sharpest edge here: `approve(spender, ~MaxUint256)` grants
 * a contract permission to move ALL of a token, forever. It is the mechanism behind most drain
 * attacks. rules.md §1 forbids softening the warning; this module flags it and the UI must render
 * the red warning + an extra confirmation.
 */
import { MaxUint256, formatUnits, getAddress } from 'ethers';
import { ERC20 } from './build';

/** A decoded, human-facing description of what a transaction does. */
export type DecodedAction =
  | { readonly kind: 'native'; readonly to: string; readonly valueWei: bigint }
  | { readonly kind: 'transfer'; readonly token: string; readonly to: string; readonly amount: bigint }
  | {
      readonly kind: 'approve';
      readonly token: string;
      readonly spender: string;
      readonly amount: bigint;
      /** 🔒 true when this grants effectively-infinite allowance. */
      readonly unlimited: boolean;
    }
  | {
      readonly kind: 'transferFrom';
      readonly token: string;
      readonly from: string;
      readonly to: string;
      readonly amount: bigint;
    }
  | { readonly kind: 'unknown'; readonly to: string; readonly valueWei: bigint; readonly data: string };

/**
 * Threshold for "unlimited". Real infinite approvals are MaxUint256, but some dApps use slightly
 * smaller sentinels (e.g. `2**256 - 1` minus a bit, or `uint96` max for Permit2). Anything within
 * a hair of the ceiling is, for the user's purposes, unlimited — so we flag generously.
 */
const UNLIMITED_THRESHOLD = MaxUint256 - MaxUint256 / 1_000_000n;

export function isUnlimitedApproval(amount: bigint): boolean {
  return amount >= UNLIMITED_THRESHOLD;
}

/**
 * Decodes a transaction's `to`/`value`/`data` into an action. Unrecognised calldata is returned
 * as `unknown` (never guessed) — the preview shows it as an opaque contract interaction, which is
 * itself a signal to the user.
 */
export function decodeAction(to: string, valueWei: bigint, data: string): DecodedAction {
  if (data === '0x' || data === '') {
    return { kind: 'native', to: getAddress(to), valueWei };
  }
  let parsed;
  try {
    parsed = ERC20.parseTransaction({ data, value: valueWei });
  } catch {
    parsed = null;
  }
  if (!parsed) {
    return { kind: 'unknown', to: getAddress(to), valueWei, data };
  }
  const token = getAddress(to);
  switch (parsed.name) {
    case 'transfer':
      return { kind: 'transfer', token, to: getAddress(parsed.args[0]), amount: parsed.args[1] };
    case 'approve': {
      const amount: bigint = parsed.args[1];
      return {
        kind: 'approve',
        token,
        spender: getAddress(parsed.args[0]),
        amount,
        unlimited: isUnlimitedApproval(amount),
      };
    }
    case 'transferFrom':
      return {
        kind: 'transferFrom',
        token,
        from: getAddress(parsed.args[0]),
        to: getAddress(parsed.args[1]),
        amount: parsed.args[2],
      };
    default:
      return { kind: 'unknown', to, valueWei, data };
  }
}

/** Renders an amount + decimals for display. Formatting happens ONLY at this display edge. */
export function formatAmount(amount: bigint, decimals: number): string {
  return formatUnits(amount, decimals);
}
