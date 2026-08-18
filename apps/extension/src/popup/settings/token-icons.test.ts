/**
 * Token artwork registry (settings/token-icons.ts).
 *
 * 🔒 The load-bearing test here is the spoofing one: artwork must be reachable ONLY through a
 * contract address, never through a symbol. A BEP-20 `symbol()` is attacker-controlled text, so
 * symbol-keyed artwork would hand the real token's mark to any contract that claims its ticker.
 */
import { describe, expect, it } from 'vitest';
import { tokenIconFor } from './token-icons';

/** The contract the placeholder artwork was added for. */
const SUBJECT = '0x8289542061779907B3898634DAc40e91eDA068B0';
/** Tether's canonical BSC USDT — a DIFFERENT contract, deliberately not in the registry. */
const CANONICAL_USDT = '0x55d398326f99059fF775485246999027B3197955';

describe('token artwork', () => {
  it('resolves artwork for the registered contract', () => {
    expect(tokenIconFor(SUBJECT)).toBe(
      '/token-icons/0x8289542061779907b3898634dac40e91eda068b0.png',
    );
  });

  it('is case-insensitive — checksummed, lowercase and uppercase all resolve alike', () => {
    const expected = tokenIconFor(SUBJECT);
    expect(tokenIconFor(SUBJECT.toLowerCase())).toBe(expected);
    expect(tokenIconFor(SUBJECT.toUpperCase())).toBe(expected);
    // 🔒 …and the checksummed form is what `tokens.ts` actually stores, so it must not be the
    // one case that misses. A registry key typed in mixed case would fail exactly here.
    expect(expected).not.toBeNull();
  });

  it('returns null for a contract with no artwork — a miss is normal, not an error', () => {
    expect(tokenIconFor('0x0000000000000000000000000000000000000000')).toBeNull();
    expect(tokenIconFor(CANONICAL_USDT)).toBeNull();
  });

  it('🔒 artwork cannot be inherited by a look-alike: nothing is keyed on a symbol', () => {
    // A scam contract returns symbol "USDT" from `symbol()`. It is a different ADDRESS, so it must
    // resolve to no artwork — the user sees a bare chip and has to read the contract, which is the
    // entire point. If this ever fails, the registry has started trusting attacker-controlled text.
    const lookAlike = '0xDeaDBeefDeAdBeEfdEadbEEFdeadbeEFdEaDbeeF';
    expect(tokenIconFor(lookAlike)).toBeNull();
    expect(tokenIconFor('USDT')).toBeNull();
    expect(tokenIconFor('')).toBeNull();
  });
});
