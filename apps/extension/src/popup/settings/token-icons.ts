/**
 * Bundled artwork for specific token contracts (Send-screen asset chips).
 *
 * WHY THIS EXISTS: `tokens.ts` stores only what the chain told us — address, symbol, decimals.
 * There is no logo field anywhere in the product and no logo SOURCE, so every token renders as
 * bare text. This module is the seam where a contract may be given artwork, and it is deliberately
 * the ONLY such seam.
 *
 * 🔒 KEYED ON THE CONTRACT ADDRESS, LOWERCASED — NEVER ON THE SYMBOL. This is the whole security
 * design, not a stylistic choice. A BEP-20 `symbol()` is attacker-controlled free text: anyone can
 * deploy a contract that returns "USDT". If artwork were keyed on symbol, every one of those
 * contracts would inherit the real token's logo the instant the user pasted its address — which is
 * precisely how token-spoofing scams get a user to treat a worthless contract as a stablecoin.
 * An address is the one identifier a deployer cannot forge.
 *
 * 🔒 LOCAL BUNDLED FILES ONLY — never a remote URL, and never a "logo" field read from chain or
 * from a stored entry. Two reasons, both load-bearing: [[rules]] forbids remote resources on a
 * surface that can hold an unlocked vault, and fetching a per-token logo would tell a third party
 * exactly which tokens this wallet holds — the same disclosure the fiat toggle exists to avoid.
 *
 * ⚠️ PLACEHOLDER ARTWORK. Entries here are stand-ins carried until the real artwork for that
 * contract exists. They are a local display convenience and assert NOTHING about what the contract
 * is, who issued it, or whether it is the well-known token whose mark it resembles. Balances,
 * symbols and decimals continue to come from the chain and are unaffected by anything in this file.
 */

/**
 * address (lowercase) → packaged asset path, resolved against the extension root at runtime.
 * ⚠️ Keys MUST be lowercase; `tokenIconFor` lowercases its argument before lookup so that a
 * checksummed, all-caps, or all-lower address all resolve to the same entry.
 */
const TOKEN_ICONS: Readonly<Record<string, string>> = {
  // ⚠️ PLACEHOLDER pending this contract's own artwork. This is NOT Tether's canonical BSC USDT
  // (`0x55d398326f99059fF775485246999027B3197955`) — it is a distinct contract, and the resemblance
  // is cosmetic only. Replace or remove when the real logo lands; nothing else needs to change.
  '0x8289542061779907b3898634dac40e91eda068b0':
    '/token-icons/0x8289542061779907b3898634dac40e91eda068b0.png',
};

/**
 * The packaged icon path for `address`, or null when the contract has none (the normal case —
 * callers must render their existing text-only presentation rather than a broken image).
 *
 * 🔒 Pure lookup: no network, no storage, no chain call. A miss is not an error.
 */
export function tokenIconFor(address: string): string | null {
  return TOKEN_ICONS[address.toLowerCase()] ?? null;
}
