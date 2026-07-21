/**
 * Transfer history (task 1.5.7).
 *
 * 🔒 Main-thread only, NEVER the crypto worker (ADR-014) — this is a network client, and the
 * worker's whole safety property is that it has nowhere to send key material. A bundle assertion
 * (`e2e/boundary.spec.ts`) proves the worker artefact contains neither `api.etherscan.io` nor
 * `txlist`.
 *
 * 🔒 Every value here is public chain data — EXCEPT the user's API key, which is passed in at
 * construction and must never cross into the worker, a log, or an error. QNovaa ships no key
 * (ADR-018); the user supplies their own (SECURITY.md A7/A8).
 */
export type { HistoryProvider, HistoryQuery, HistoryTx, TokenTransferTx, TxDirection } from './types';
export { HistoryError, type HistoryErrorCode } from './errors';
export {
  EtherscanHistoryProvider,
  deriveDirection,
  parseTxList,
  parseTokenTxList,
  type EtherscanOptions,
} from './etherscan';
