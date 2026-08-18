/**
 * @qnovaa/core public API barrel.
 * Types for not-yet-built seams; runtime API for what's implemented (task 1.1: vault protocol).
 */
export type { Signer, SchemeId, SignatureBundle, AccountRef } from './signers/signer';
export type { SignerFactory } from './signers/registry';
export type { KdfLabel, AccountLabel } from './kdf/labels';
export type { ChainId, ChainConfig, ChainRpcUrls } from './chains/registry';
export { createChainRegistry, isSignCapable } from './chains/registry';
export type { StorageAdapter } from './adapters/storage';
// `Scheduler` was removed 2026-08 — an interface with no implementation and no consumer since
// 1.5.6 shipped without it. The scheduling seam itself is still architecture.md §7; re-add the
// interface WITH its first implementation, not before.

// RPC (task 1.5.1). 🔒 Main-thread only, NEVER the crypto worker (ADR-014) — the worker has no
// network access, which is why a compromised worker has nowhere to send key material.
// Every value here is public: balances, gas, nonces, receipts, already-signed broadcast payloads.
export type {
  RpcProvider,
  ChainRpcConfig,
  CallRequest,
  FeeData,
  TxReceipt,
  BlockTag,
} from './rpc/provider';
export { FailoverRpcProvider, type FailoverOptions } from './rpc/failover';
export { RpcUnavailableError, RpcCallError, RpcRevertError } from './rpc/errors';
export { decodeRevertReason, type FetchLike } from './rpc/transport';
export type { SignRequest, TxIntent, SignedTx } from './tx/types';

// Transfer history (task 1.5.7). 🔒 Main-thread only, same rule and same reason as RPC above
// (ADR-014) — a network client must never exist inside the vault. OFF by default and driven by
// a key the USER supplies; QNovaa ships none (ADR-018, decision D holds).
export type { HistoryProvider, HistoryQuery, HistoryTx, TokenTransferTx, TxDirection } from './history/types';
export { HistoryError, type HistoryErrorCode } from './history/errors';
export {
  EtherscanHistoryProvider,
  deriveDirection,
  parseTxList,
  parseTokenTxList,
  type EtherscanOptions,
} from './history/etherscan';

// Transaction pipeline (task 1.5.3/1.5.5). Main-thread safe: intent construction, calldata decode,
// and simulation are PUBLIC — no key material. Signing (tx/sign) lives in @qnovaa/core/crypto only.
// 🔒 A boundary test proves importing these does not drag secp256k1/wordlist/WASM into the popup.
export {
  buildTransaction,
  nativeTransferIntent,
  tokenTransferIntent,
  parseAmount,
  checksumAddress,
  NATIVE_DECIMALS,
  ERC20,
} from './tx/build';
export {
  decodeAction,
  isUnlimitedApproval,
  formatAmount,
  type DecodedAction,
} from './tx/decode';
export {
  Level1Simulator,
  type SimulationProvider,
  type SimulationResult,
} from './tx/simulate';
export {
  curatedTokens,
  pinnedTokens,
  fetchToken,
  isContract,
  findSymbolCollision,
  TokenImportError,
  tokenBalance,
  CURATED_TOKENS,
  type TokenInfo,
} from './tx/tokens';
export {
  MAX_DECIMALS,
  MAX_SYMBOL_LENGTH,
  MAX_NAME_LENGTH,
  isValidDecimals,
} from './tx/bounds';
export {
  multicall,
  hasMulticall3,
  MULTICALL3,
  MULTICALL3_ADDRESS,
  MULTICALL_CHUNK,
  type Call3,
  type Call3Result,
} from './tx/multicall';

// Byte codecs — PURE ENCODING (TextEncoder/btoa), zero crypto dependencies. Safe on the main
// thread: the popup needs them to move public base64 (credentialId, prfSalt) across the WebAuthn
// boundary in task 1.3. 🔒 This is NOT a crypto export — the crypto runtime stays behind
// @qnovaa/core/crypto, which ESLint still bans on the main thread.
// `bufferSource` is the repo-standard narrowing helper for the TS 5.7+ typed-array generic
// split (Uint8Array<ArrayBufferLike> → BufferSource). Identity cast, zero runtime cost.
export { bytesToBase64, base64ToBytes, bytesToHex, hexToBytes, bufferSource } from './crypto/bytes';

// Descriptor codec (task 1.2) — pure byte ops, safe for any context.
export {
  SchemeByte,
  DESCRIPTOR_LENGTH,
  DESCRIPTOR_VERSION,
  FLAG_ENTITLEMENT,
  encodeDescriptor,
  decodeDescriptor,
} from './descriptor/descriptor';
export type { AccountDescriptor } from './descriptor/descriptor';

// VaultEnvelope TYPE only — the crypto runtime lives in @qnovaa/core/crypto (worker-only).
// 🔒 VaultCredential/PrfEnrollment are types the POPUP legitimately constructs (task 1.3):
// the PRF secret inside them is an unexportable CryptoKey handle, never raw bytes.
export type {
  VaultEnvelopeV1,
  VaultWrap,
  VaultCredential,
  PrfEnrollment,
} from './vault/protocol';

// Vault protocol (task 1.1) — runtime API + types.
export {
  DEFAULT_IDLE_LOCK_MS,
  DEFAULT_REQUEST_TIMEOUT_MS,
  VaultErrorCode,
  VaultProtocolError,
  parseVaultRequest,
  parseVaultResponse,
  parseVaultMessage,
} from './vault/protocol';
export type { VaultRequest, VaultResponse, VaultEvent, VaultMessage } from './vault/protocol';
export { VaultSession } from './vault/session';
export { handleVaultRequest } from './vault/dispatch';
// 🔒 The one-time mnemonic grant (ADR-012). Pure state machine, no secrets — the worker owns
// an instance; it lives in core so it can be exhaustively negative-tested.
export { MnemonicGrant } from './vault/grant';
export { zeroize, zeroizeAll } from './vault/zeroize';
