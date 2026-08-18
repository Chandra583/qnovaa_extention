/**
 * Shared bounds for untrusted token metadata (task 1.11.2).
 *
 * 🔒 WHY ONE MODULE. These limits were literals duplicated in three places — `tx/tokens.ts`,
 * the extension's `settings/tokens.ts`, and `history/etherscan.ts`. Three copies of one rule is
 * three chances to fix a bound in one place and leave a hole in another, and the hole is not
 * theoretical: `symbol()` and `name()` are attacker-controlled strings that a token contract can
 * make arbitrarily long, so whichever copy is loosest is the one that ships.
 */

/**
 * 🔒 Widest `decimals()` we will accept from a contract.
 *
 * Decimals decide where the decimal point lands on a transfer, so a bogus value is a fund-loss
 * bug, not a display glitch. Real tokens live in 0–18; the ceiling is set well above that because
 * the goal is to reject nonsense (a `uint8` returning 200, a contract answering with garbage),
 * not to second-guess an unusual but honest token.
 */
export const MAX_DECIMALS = 36;

/**
 * 🔒 Longest `symbol()` we will store or render. A real ticker is a few characters; anything
 * longer is either broken or an attempt to push text through a UI that assumed it was short.
 */
export const MAX_SYMBOL_LENGTH = 32;

/**
 * 🔒 Longest `name()` we will store or render. Looser than the symbol because names legitimately
 * run to a few words, but still bounded — this string is attacker-controlled.
 */
export const MAX_NAME_LENGTH = 128;

/** True when `value` is a plausible `decimals()` answer from a real ERC-20. */
export function isValidDecimals(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= MAX_DECIMALS;
}
