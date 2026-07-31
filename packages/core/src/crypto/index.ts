/**
 * @qnovaa/core/crypto — WORKER-ONLY entry. 🔒 Importing this on the main thread
 * (popup/background) is banned by ESLint (rules.md DONE 1.2: zero crypto on main
 * thread). Everything here touches or derives key material.
 */
export { randomBytes } from './random';
export { aesGcmEncrypt, aesGcmDecrypt, type AesGcmCiphertext } from './aes';
export {
  utf8ToBytes,
  bytesToUtf8,
  bytesToBase64,
  base64ToBytes,
  bytesToHex,
  hexToBytes,
} from './bytes';
export { hkdf, type Ikm } from '../kdf/hkdf';
export { deriveKek, ARGON2_DEFAULT, ARGON2_TEST, type Argon2Profile } from '../kdf/argon2';
export { sealVault, openVault, VaultAuthError } from '../vault/envelope';
export { createVault, importVault, openVaultKeyring } from '../vault/manager';
export type { CreatedVault, OpenedVault } from '../vault/manager';
export {
  Keyring,
  checkPhrase,
  normalizePhrase,
  type DerivedAccount,
  type PhraseCheck,
} from '../keyring/keyring';
export { EcdsaSigner } from '../signers/ecdsa';
export { MlDsaSigner, verifyMlDsa } from '../signers/mldsa';
export { signerRegistry, type SignerFactory } from '../signers/registry';
// PQ Lab — the testnet-only demonstration (ADR-022). Worker-only: it touches signers.
export { runPqLab, PQ_LAB_CHAIN_ID, type PqLabEntry, type PqLabResult } from '../demo/pqlab';
// Signing a transaction — worker-only (touches the private key via the Signer). Task 1.5.3.
export { signIntent } from '../tx/sign';
