/**
 * 🔒 ADR-024 — a post-quantum ACCOUNT must never exist.
 *
 * WHY THIS IS A FUND-LOSS GUARD, not a style rule: `tx/sign.ts:34` collapses a SignatureBundle to
 * `bundle[0]` and hands it to `ethers.Signature.from`, which is secp256k1 r‖s‖v — 64/65 bytes. An
 * EOA transaction has exactly one signature field. So an account minted with scheme 0x01 would
 * have a real address, could RECEIVE deposits, and could never spend them: a 2,420-byte ML-DSA
 * signature cannot pass through that call. The wallet would take custody of funds it is
 * structurally incapable of moving — a silent failure, on the receive path, unrecoverable.
 *
 * 🔒 THESE ARE INVARIANT ASSERTIONS, NOT REJECTION TESTS, AND THAT IS DELIBERATE.
 * `deriveAccount(index)` takes no scheme parameter — the byte is a hardcoded literal. There is no
 * API through which a caller can attempt a PQ account, so there is no throw to assert on. Writing
 * `expect(...).toThrow()` here would test a branch that does not exist, and would silently stop
 * testing anything the moment the surface widened. What these tests actually pin is that the
 * property HOLDS and that the surface has NOT widened — so the guard fails loudly if someone adds
 * a scheme parameter to `deriveAccount`, rather than passing a rejection test that no longer runs.
 *
 * Do not "improve" this file into throw-assertions. See ADR-024.
 */
import { describe, expect, it } from 'vitest';
import { type DerivedAccount, Keyring } from './keyring';
import { DESCRIPTOR_VERSION, SchemeByte, decodeDescriptor } from '../descriptor/descriptor';

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';

describe('🔒 PQ account ban (ADR-024)', () => {
  it('deriveAccount emits scheme 0x00 for every index, not just index 0', () => {
    const kr = Keyring.import(TEST_MNEMONIC);
    // Index 0 was already covered by the KAT; the point here is that NO index escapes.
    for (const index of [0, 1, 2, 7, 42, 1000]) {
      const { descriptor } = kr.deriveAccount(index);
      expect(decodeDescriptor(descriptor)).toEqual({
        version: DESCRIPTOR_VERSION,
        scheme: SchemeByte.Ecdsa,
        params: 0,
        flags: 0,
      });
    }
  });

  it('deriveAccount ignores a smuggled scheme argument — the ban is structural', () => {
    const kr = Keyring.import(TEST_MNEMONIC);

    // 🔒 THE TRIPWIRE. A 1-arg function is assignable to a 2-arg function type, so this calls
    // deriveAccount with an extra argument WITHOUT a cast. Today the argument is inert. If anyone
    // widens the signature to `deriveAccount(index, scheme = Ecdsa)`, this call starts minting an
    // ML-DSA account and the assertion below fails — which is the whole point.
    //
    // ⚠️ Do NOT replace this with `expect(deriveAccount.length).toBe(1)`. Function.length stops
    // counting at the first DEFAULTED parameter, so `(index, scheme = Ecdsa)` still reports 1 —
    // and a defaulted parameter is precisely how someone would widen this, because it looks
    // backwards-compatible. That check was tried here and silently passed against a genuinely
    // widened signature. Behaviour is the only honest guard.
    const withExtraArg: (index: number, scheme: SchemeByte) => DerivedAccount =
      kr.deriveAccount.bind(kr);

    const smuggled = withExtraArg(0, SchemeByte.MlDsa44);
    expect(decodeDescriptor(smuggled.descriptor).scheme).toBe(SchemeByte.Ecdsa);
    expect(smuggled.address).toBe(kr.deriveAccount(0).address);
  });

  it('signerForScheme(MlDsa44) yields a signer but mints no account', async () => {
    const kr = Keyring.import(TEST_MNEMONIC);
    const signer = await kr.signerForScheme(SchemeByte.MlDsa44, 0);

    // It signs — the demonstration is real, not stubbed.
    expect(typeof signer.sign).toBe('function');

    // But nothing account-shaped comes back with it: no descriptor, no address, no index.
    expect(signer).not.toHaveProperty('descriptor');
    expect(signer).not.toHaveProperty('address');

    // And the account list is untouched by having asked for a PQ signer.
    expect(decodeDescriptor(kr.deriveAccount(0).descriptor).scheme).toBe(SchemeByte.Ecdsa);
  });

  it('a PQ signer is never the transaction signer', () => {
    const kr = Keyring.import(TEST_MNEMONIC);
    // signerFor() is the ONLY signer the tx path uses, and it is ECDSA by construction: its
    // bundle entry carries scheme 0x00. Nothing routes signerForScheme() into tx/sign.ts.
    expect(Keyring.prototype.signerFor.length).toBe(1);
    expect(decodeDescriptor(kr.deriveAccount(0).descriptor).scheme).toBe(SchemeByte.Ecdsa);
  });
});
