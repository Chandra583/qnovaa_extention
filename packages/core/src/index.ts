/**
 * @qnovaa/core public API barrel.
 * Types for not-yet-built seams; runtime API for what's implemented (task 1.1: vault protocol).
 */
export type { Signer, SchemeId, SignatureBundle, AccountRef } from './signers/signer';
export type { SignerFactory } from './signers/registry';
export type { SchemeByte, AccountDescriptor } from './descriptor/descriptor';
export type { KdfLabel, AccountLabel } from './kdf/labels';
export type { ChainId, ChainConfig, ChainRpcUrls } from './chains/registry';
export type { StorageAdapter } from './adapters/storage';
export type { Scheduler } from './adapters/scheduler';
export type { VaultEnvelopeV1 } from './vault/envelope';
export type { Keyring } from './keyring/keyring';
export type { RpcProvider, ChainRpcConfig } from './rpc/provider';
export type { SignRequest, TxIntent } from './tx/types';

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
