/**
 * ERC-4337 UserOperation builder — the post-quantum transaction path (phases.md 1.9.6.3, ADR-026).
 *
 * 🔒 THIS DOES NOT REPLACE `sign.ts`. `signIntent()` remains the EOA path, untouched and
 * ECDSA-only, exactly as ADR-024 requires. A UserOp is a *different kind of thing*: it is not an
 * EOA transaction, it carries no `v`/`r`/`s`, and it is submitted to a bundler rather than
 * broadcast with `eth_sendRawTransaction`. The two live side by side.
 *
 * **EntryPoint v0.7+ (`PackedUserOperation`).** Kohaku's `ZKNOX_ERC4337_account.sol` imports
 * `account-abstraction/contracts/core/BaseAccount.sol`'s `PackedUserOperation`, so gas limits and
 * fees are packed into `bytes32` pairs. v0.6's unpacked struct hashes differently and would produce
 * a signature the EntryPoint rejects with no useful error.
 *
 * 🔒 TESTNET ONLY, enforced here at the core level — the same guarantee `mldsa.ts:52` gives the
 * demo signer, and ADR-026 condition (c). This is structural, not a UI setting or a build flag.
 */
import { AbiCoder, getAddress, keccak256 } from 'ethers';
import { SchemeByte } from '../descriptor/descriptor';
import type { SignatureBundle } from '../signers/signer';

/**
 * The canonical EntryPoint v0.7 address — identical on every chain that has one, deployed via
 * Nick's method. Verified present on BSC testnet (16,035 bytes of code) on 2026-08-04.
 */
export const ENTRY_POINT_V07 = '0x0000000071727De22E5E9d8BAf0edAc6f37da032';

/** 🔒 BSC testnet. The ONLY chain a post-quantum UserOp may target (ADR-026). */
export const PQ_USEROP_CHAIN_ID = 97;

/** A UserOperation in its readable form; packing happens on the way to the hash. */
export interface UserOperation {
  /** The smart-account address. */
  readonly sender: string;
  /** 2D EntryPoint nonce — `key << 64 | sequence`, NOT the EOA transaction count. */
  readonly nonce: bigint;
  /** Factory call that deploys the account, or `0x` once it exists. */
  readonly initCode: string;
  /** The call the account should execute. */
  readonly callData: string;
  readonly callGasLimit: bigint;
  readonly verificationGasLimit: bigint;
  readonly preVerificationGas: bigint;
  readonly maxFeePerGas: bigint;
  readonly maxPriorityFeePerGas: bigint;
  readonly paymasterAndData: string;
}

const abi = AbiCoder.defaultAbiCoder();

/**
 * Packs two 128-bit values into one `bytes32`, high first — `UserOperationLib.packUints`.
 * 🔒 Order matters and is not symmetric: `accountGasLimits` is
 * (verificationGasLimit ‖ callGasLimit) and `gasFees` is (maxPriorityFeePerGas ‖ maxFeePerGas).
 * Swapping either pair yields a valid-looking bytes32 and a wrong hash.
 */
function packUints(high: bigint, low: bigint): string {
  if (high < 0n || high >= 1n << 128n) throw new RangeError(`packUints: high out of range: ${String(high)}`);
  if (low < 0n || low >= 1n << 128n) throw new RangeError(`packUints: low out of range: ${String(low)}`);
  return `0x${((high << 128n) | low).toString(16).padStart(64, '0')}`;
}

/** `accountGasLimits = verificationGasLimit ‖ callGasLimit`. */
export function packAccountGasLimits(op: UserOperation): string {
  return packUints(op.verificationGasLimit, op.callGasLimit);
}

/** `gasFees = maxPriorityFeePerGas ‖ maxFeePerGas`. */
export function packGasFees(op: UserOperation): string {
  return packUints(op.maxPriorityFeePerGas, op.maxFeePerGas);
}

/**
 * Builds the 2D EntryPoint nonce.
 *
 * 🔒 This is NOT `eth_getTransactionCount`. The EntryPoint keeps a 192-bit `key` and a 64-bit
 * `sequence`; the EOA nonce of anything is irrelevant to a UserOp. `tx/ledger.ts`'s nonce logic
 * does not apply here and must not be reused.
 */
export function encodeNonce(key: bigint, sequence: bigint): bigint {
  if (key < 0n || key >= 1n << 192n) throw new RangeError(`nonce key out of range: ${String(key)}`);
  if (sequence < 0n || sequence >= 1n << 64n) throw new RangeError(`nonce sequence out of range: ${String(sequence)}`);
  return (key << 64n) | sequence;
}

/**
 * Computes the `userOpHash` exactly as EntryPoint v0.7 does — this is the digest that gets signed,
 * so any deviation produces a signature the chain rejects without explaining why.
 *
 *   inner = keccak256(abi.encode(sender, nonce, keccak256(initCode), keccak256(callData),
 *                                accountGasLimits, preVerificationGas, gasFees,
 *                                keccak256(paymasterAndData)))
 *   hash  = keccak256(abi.encode(inner, entryPoint, chainId))
 *
 * 🔒 Note the dynamic fields are *hashed*, not inlined. KAT-tested against the live EntryPoint on
 * BSC testnet, not against my reading of the spec.
 */
export function getUserOpHash(op: UserOperation, entryPoint: string, chainId: number): string {
  const inner = keccak256(
    abi.encode(
      ['address', 'uint256', 'bytes32', 'bytes32', 'bytes32', 'uint256', 'bytes32', 'bytes32'],
      [
        getAddress(op.sender),
        op.nonce,
        keccak256(op.initCode),
        keccak256(op.callData),
        packAccountGasLimits(op),
        op.preVerificationGas,
        packGasFees(op),
        keccak256(op.paymasterAndData),
      ],
    ),
  );
  return keccak256(abi.encode(['bytes32', 'address', 'uint256'], [inner, getAddress(entryPoint), chainId]));
}

/**
 * Encodes a hybrid SignatureBundle into the `userOp.signature` field.
 *
 * `ZKNOX_ERC4337_account.sol` decodes it as `abi.decode(userOp.signature, (bytes, bytes))` and
 * requires **both** to verify — pre-quantum (ECDSA) and post-quantum (ML-DSA-44).
 *
 * 🔒 This is the first place ADR-005's array becomes load-bearing rather than displayed. The
 * ordering is a consensus rule, not a convention: entry 0 MUST be ECDSA (0x00), entry 1 MUST be
 * ML-DSA-44 (0x01). A swapped bundle produces a well-formed UserOp that fails validation on-chain,
 * so it is rejected here instead — where the error can say why.
 */
export function encodeHybridSignature(bundle: SignatureBundle): string {
  if (bundle.length !== 2) {
    throw new RangeError(`hybrid signature needs exactly 2 entries, got ${String(bundle.length)}`);
  }
  const [ecdsa, mldsa] = bundle;
  if (ecdsa === undefined || mldsa === undefined) {
    throw new RangeError('hybrid signature bundle has a missing entry');
  }
  if (ecdsa.scheme !== SchemeByte.Ecdsa) {
    throw new RangeError(`hybrid signature entry 0 must be ECDSA (0x00), got 0x${ecdsa.scheme.toString(16)}`);
  }
  if (mldsa.scheme !== SchemeByte.MlDsa44) {
    throw new RangeError(`hybrid signature entry 1 must be ML-DSA-44 (0x01), got 0x${mldsa.scheme.toString(16)}`);
  }
  return abi.encode(['bytes', 'bytes'], [hexOf(ecdsa.bytes), hexOf(mldsa.bytes)]);
}

function hexOf(bytes: Uint8Array): string {
  let out = '0x';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

/**
 * 🔒 The chain gate. Mirrors `mldsa.ts:52` — a post-quantum UserOp may target BSC testnet and
 * nothing else, refused in the core so no shell, flag or setting can widen it.
 *
 * The verifier this path depends on is explicitly unaudited ("DO NOT USE IN PRODUCTION, LOSS OF
 * FUND WILL OCCUR"), so mainnet is not a policy choice here — it is out of the question until the
 * third-party audit (ADR-026, [[prd]] §7).
 */
export function assertPqUserOpChain(chainId: number): void {
  if (chainId !== PQ_USEROP_CHAIN_ID) {
    throw new Error(
      `post-quantum UserOps are BSC testnet (${String(PQ_USEROP_CHAIN_ID)}) only, refused chainId ${String(chainId)}`,
    );
  }
}
