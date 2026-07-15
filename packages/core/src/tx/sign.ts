/**
 * Intent → signed rawTx (task 1.5.3.4). WORKER-ONLY: the private key lives only in the crypto
 * worker, and this is where a TxIntent becomes a broadcast-ready transaction.
 *
 * 🔒 The signature comes through the `Signer` interface (rules.md Prime Directive 3) — a
 * SignatureBundle ARRAY. For ECDSA the bundle is length 1; when hybrid ML-DSA lands (1.9) the
 * bundle grows and THIS code composes them, with no send-flow change. No ethers signing is called
 * from app code.
 */
import { Signature, getBytes, hexlify } from 'ethers';
import type { Signer } from '../signers/signer';
import { buildTransaction } from './build';
import type { SignedTx, TxIntent } from './types';

/**
 * Builds the transaction, signs its hash through the Signer, reassembles, and serialises.
 * Verified against ethers 6.17.0: `Transaction.from(rawTx)` recovers the correct sender/value/chainId.
 */
export async function signIntent(
  signer: Signer,
  accountIndex: number,
  intent: TxIntent,
): Promise<SignedTx> {
  const tx = buildTransaction(intent);
  const digest = getBytes(tx.unsignedHash);

  const bundle = await signer.sign({ accountIndex, chainId: intent.chainId, digest });
  const first = bundle[0];
  if (!first) {
    throw new Error('empty signature bundle');
  }
  // ECDSA today: one 65-byte r||s||v serialization. (Hybrid: the extra bundle entries attach to a
  // 4337 UserOp instead — a different path added in crypto Phase 1, not here.)
  tx.signature = Signature.from(hexlify(first.bytes));

  // `hash` is null on an unsigned tx; it is non-null now that a signature is attached.
  const { hash } = tx;
  if (hash === null) {
    throw new Error('transaction hash unavailable after signing');
  }
  return { rawTx: tx.serialized, hash };
}
