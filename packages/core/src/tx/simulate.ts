/**
 * Transaction simulation (task 1.5.5.1, decision C: Level 1).
 * 🔒 rules.md §1: NO signing flow skips this. One path, no bypasses. The `SimulationProvider`
 * interface exists so Level 2 (trace balance-diffs) and Level 3 (external intel) plug in later
 * without touching the send flow.
 */
import type { RpcProvider } from '../rpc/provider';
import { RpcRevertError } from '../rpc/errors';
import type { TxIntent } from './types';

/** The verdict the preview renders. `ok:false` blocks the send with a readable reason. */
export interface SimulationResult {
  readonly ok: boolean;
  /** Decoded revert reason when the tx would fail; null when it passed or gave no reason. */
  readonly revertReason: string | null;
  /** Gas the node estimates; null when it could not be estimated (usually because it reverts). */
  readonly gasEstimate: bigint | null;
}

/** Pluggable simulation depth. Level 1 today; Level 2/3 implement the same interface later. */
export interface SimulationProvider {
  simulate(intent: TxIntent): Promise<SimulationResult>;
}

/**
 * Level 1: an `eth_call` dry-run to catch reverts (with the decoded reason), plus `estimateGas`.
 * A revert is a CLEAN "no" — the tx would fail on-chain, so we block it and show why, rather than
 * letting the user burn gas on a doomed send.
 */
export class Level1Simulator implements SimulationProvider {
  constructor(private readonly rpc: RpcProvider) {}

  async simulate(intent: TxIntent): Promise<SimulationResult> {
    const request = {
      to: intent.to,
      data: intent.data,
      value: intent.value,
    };
    try {
      // eth_call executes against current state without broadcasting — reverts surface here.
      await this.rpc.call(request);
    } catch (err) {
      if (err instanceof RpcRevertError) {
        return { ok: false, revertReason: err.reason, gasEstimate: null };
      }
      throw err; // transport failure — not a verdict; let the caller surface a network error
    }
    // Didn't revert. Estimate gas too (also reverts for some failure modes eth_call misses).
    try {
      const gasEstimate = await this.rpc.estimateGas(request);
      return { ok: true, revertReason: null, gasEstimate };
    } catch (err) {
      if (err instanceof RpcRevertError) {
        return { ok: false, revertReason: err.reason, gasEstimate: null };
      }
      throw err;
    }
  }
}
