/**
 * ERC-4337 UserOperation tests (phases.md 1.9.6.3, ADR-026).
 *
 * 🔒 The `userOpHash` KAT below was produced by the **live EntryPoint v0.7 on BSC testnet**
 * (`0x0000000071727De22E5E9d8BAf0edAc6f37da032`, 16,035 bytes of code) via `eth_call` on
 * 2026-08-04 — not by re-deriving the spec on paper. That digest is what gets signed, so a wrong
 * hash means an on-chain rejection with no diagnostic. If this test ever fails, suspect our
 * encoding, not the EntryPoint.
 *
 * Reproduce:
 *   ep.getUserOpHash({sender, nonce, initCode, callData, accountGasLimits,
 *                     preVerificationGas, gasFees, paymasterAndData, signature})
 */
import { describe, expect, it } from 'vitest';
import {
  ENTRY_POINT_V07,
  PQ_USEROP_CHAIN_ID,
  type UserOperation,
  assertPqUserOpChain,
  encodeHybridSignature,
  encodeNonce,
  getUserOpHash,
  packAccountGasLimits,
  packGasFees,
} from './userop';
import { SchemeByte } from '../descriptor/descriptor';

/** The exact operation submitted to the live EntryPoint to obtain the reference hash. */
const OP: UserOperation = {
  sender: '0x1111111111111111111111111111111111111111',
  nonce: 42n,
  initCode: '0x',
  callData: '0xb61d27f6',
  callGasLimit: 500_000n,
  verificationGasLimit: 300_000n,
  preVerificationGas: 60_000n,
  maxFeePerGas: 3_000_000_000n,
  maxPriorityFeePerGas: 1_000_000_000n,
  paymasterAndData: '0x',
};

const LIVE_USER_OP_HASH = '0x16c22676486287eaad5da6acc3ae0f6cbc6818b7c7ee6d217485070cfb2daddc';

describe('UserOperation packing (EntryPoint v0.7)', () => {
  it('🔒 accountGasLimits is verificationGasLimit ‖ callGasLimit — not the reverse', () => {
    // 300000 = 0x493e0 in the HIGH half, 500000 = 0x7a120 in the LOW half.
    expect(packAccountGasLimits(OP)).toBe(
      '0x000000000000000000000000000493e00000000000000000000000000007a120',
    );
  });

  it('🔒 gasFees is maxPriorityFeePerGas ‖ maxFeePerGas — not the reverse', () => {
    expect(packGasFees(OP)).toBe('0x0000000000000000000000003b9aca00000000000000000000000000b2d05e00');
  });

  it('rejects a value too large for its 128-bit lane', () => {
    expect(() => packGasFees({ ...OP, maxFeePerGas: 1n << 128n })).toThrow(/out of range/);
  });
});

describe('getUserOpHash', () => {
  it('🔒 KAT: matches the LIVE BSC-testnet EntryPoint v0.7', () => {
    expect(getUserOpHash(OP, ENTRY_POINT_V07, PQ_USEROP_CHAIN_ID)).toBe(LIVE_USER_OP_HASH);
  });

  it('binds the chainId — the same op on another chain hashes differently', () => {
    expect(getUserOpHash(OP, ENTRY_POINT_V07, 56)).not.toBe(LIVE_USER_OP_HASH);
  });

  it('binds the EntryPoint address', () => {
    const other = '0x0000000000000000000000000000000000000001';
    expect(getUserOpHash(OP, other, PQ_USEROP_CHAIN_ID)).not.toBe(LIVE_USER_OP_HASH);
  });

  it('changes when any field changes — nothing is silently dropped from the preimage', () => {
    const fields: Partial<UserOperation>[] = [
      { sender: '0x2222222222222222222222222222222222222222' },
      { nonce: 43n },
      { initCode: '0xff' },
      { callData: '0xb61d27f7' },
      { callGasLimit: 500_001n },
      { verificationGasLimit: 300_001n },
      { preVerificationGas: 60_001n },
      { maxFeePerGas: 3_000_000_001n },
      { maxPriorityFeePerGas: 1_000_000_001n },
      { paymasterAndData: '0xff' },
    ];
    for (const patch of fields) {
      expect(getUserOpHash({ ...OP, ...patch }, ENTRY_POINT_V07, PQ_USEROP_CHAIN_ID)).not.toBe(
        LIVE_USER_OP_HASH,
      );
    }
  });

  it('accepts a lowercase sender — addresses are checksummed internally', () => {
    expect(getUserOpHash({ ...OP, sender: OP.sender.toLowerCase() }, ENTRY_POINT_V07, PQ_USEROP_CHAIN_ID)).toBe(
      LIVE_USER_OP_HASH,
    );
  });
});

describe('encodeNonce (2D EntryPoint nonce)', () => {
  it('packs key ‖ sequence, NOT an EOA transaction count', () => {
    expect(encodeNonce(0n, 0n)).toBe(0n);
    expect(encodeNonce(0n, 5n)).toBe(5n);
    expect(encodeNonce(1n, 0n)).toBe(1n << 64n);
    expect(encodeNonce(1n, 7n)).toBe((1n << 64n) | 7n);
  });

  it('rejects out-of-range key or sequence', () => {
    expect(() => encodeNonce(1n << 192n, 0n)).toThrow(/key out of range/);
    expect(() => encodeNonce(0n, 1n << 64n)).toThrow(/sequence out of range/);
  });
});

describe('encodeHybridSignature — ADR-005 array made load-bearing', () => {
  const ecdsa = { scheme: SchemeByte.Ecdsa, bytes: new Uint8Array([0xaa, 0xbb]) };
  const mldsa = { scheme: SchemeByte.MlDsa44, bytes: new Uint8Array([0xcc, 0xdd]) };

  it('encodes both halves as abi.encode(bytes,bytes) — the account requires BOTH', () => {
    const encoded = encodeHybridSignature([ecdsa, mldsa]);
    expect(encoded.startsWith('0x')).toBe(true);
    expect(encoded).toContain('aabb');
    expect(encoded).toContain('ccdd');
  });

  it('🔒 rejects a swapped bundle — order is a consensus rule, not a convention', () => {
    expect(() => encodeHybridSignature([mldsa, ecdsa])).toThrow(/entry 0 must be ECDSA/);
  });

  it('🔒 rejects a length-1 bundle — a hybrid account needs both signatures', () => {
    expect(() => encodeHybridSignature([ecdsa])).toThrow(/exactly 2 entries/);
    expect(() => encodeHybridSignature([])).toThrow(/exactly 2 entries/);
  });

  it('rejects an unexpected scheme in slot 1', () => {
    const slh = { scheme: SchemeByte.SlhDsa128s, bytes: new Uint8Array([1]) };
    expect(() => encodeHybridSignature([ecdsa, slh])).toThrow(/entry 1 must be ML-DSA-44/);
  });
});

describe('🔒 assertPqUserOpChain — the structural testnet gate', () => {
  it('permits BSC testnet only', () => {
    expect(() => { assertPqUserOpChain(97); }).not.toThrow();
  });

  it('refuses mainnet and every read-only chain', () => {
    for (const chainId of [56, 1, 137, 0, 11155111]) {
      expect(() => { assertPqUserOpChain(chainId); }).toThrow(/BSC testnet \(97\) only/);
    }
  });
});
