/**
 * @qnovaa/core public API barrel.
 * Types for not-yet-built seams; runtime API for what's implemented (task 1.1: vault protocol).
 */
export type { Signer, SchemeId, SignatureBundle, AccountRef } from './signers/signer';
export type { SignerFactory } from './signers/registry';
export type { KdfLabel, AccountLabel } from './kdf/labels';
export type { ChainId, ChainConfig, ChainRpcUrls } from './chains/registry';
export type { StorageAdapter } from './adapters/storage';
export type { Scheduler } from './adapters/scheduler';
export type { RpcProvider, ChainRpcConfig } from './rpc/provider';
export type { SignRequest, TxIntent } from './tx/types';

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
export type { VaultEnvelopeV1, VaultWrap } from './vault/protocol';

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
export { zeroize, zeroizeAll } from './vault/zeroize';
