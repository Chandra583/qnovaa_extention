/**
 * Vault manager — orchestrates keyring + envelope for create/unlock (architecture.md §3.2).
 * Worker-only. Returns the keyring (held in worker memory) plus the account's PUBLIC
 * metadata and, on create, the encrypted envelope (safe to persist/cross the boundary).
 */
import { bytesToHex, bytesToUtf8, utf8ToBytes } from '../crypto/bytes';
import { ARGON2_DEFAULT, type Argon2Profile } from '../kdf/argon2';
import { Keyring, type DerivedAccount } from '../keyring/keyring';
import { openVault, sealVault } from './envelope';
import type { PrfEnrollment, VaultCredential, VaultEnvelopeV1 } from './protocol';

/** The plaintext sealed inside the envelope. 🔒 Contains the mnemonic — worker-only. */
interface VaultPayload {
  readonly phrase: string;
  readonly accounts: readonly { readonly index: number; readonly descriptor: string }[];
}

/** An unlocked vault: live keyring + the first account's public metadata. */
export interface OpenedVault {
  readonly keyring: Keyring;
  readonly account: DerivedAccount;
}

/** A freshly created vault, plus its encrypted envelope to persist. */
export interface CreatedVault extends OpenedVault {
  readonly envelope: VaultEnvelopeV1;
}

/**
 * Generates a new wallet, derives account 0, and seals it under `passphrase`.
 * When `prf` is supplied, the passkey gets an additive second wrap of the same vault
 * secret — 🔒 the passphrase wrap is written either way (task 1.3, decision A).
 */
export async function createVault(
  passphrase: string,
  profile: Argon2Profile = ARGON2_DEFAULT,
  prf?: PrfEnrollment,
): Promise<CreatedVault> {
  const keyring = Keyring.generate();
  const account = keyring.deriveAccount(0);
  const descriptorHex = bytesToHex(account.descriptor);
  const payload: VaultPayload = {
    phrase: keyring.phrase,
    accounts: [{ index: 0, descriptor: descriptorHex }],
  };
  const envelope = await sealVault(
    utf8ToBytes(JSON.stringify(payload)),
    passphrase,
    [descriptorHex],
    profile,
    prf,
  );
  return { keyring, account, envelope };
}

/**
 * Imports an existing wallet from a mnemonic and seals it (task 1.4.3).
 * 🔒 The checksum is validated HERE, in the worker (`Keyring.import` → ethers throws on a bad
 * phrase) — never on the main thread. Backup verification is implied: the user already has
 * the phrase, so there is nothing to make them write down.
 */
export async function importVault(
  phrase: string,
  passphrase: string,
  profile: Argon2Profile = ARGON2_DEFAULT,
  prf?: PrfEnrollment,
): Promise<CreatedVault> {
  const keyring = Keyring.import(phrase); // throws on bad checksum
  const account = keyring.deriveAccount(0);
  const descriptorHex = bytesToHex(account.descriptor);
  const payload: VaultPayload = {
    phrase: keyring.phrase,
    accounts: [{ index: 0, descriptor: descriptorHex }],
  };
  const envelope = await sealVault(
    utf8ToBytes(JSON.stringify(payload)),
    passphrase,
    [descriptorHex],
    profile,
    prf,
  );
  return { keyring, account, envelope };
}

/** Decrypts an envelope and rebuilds the keyring (wrong credential → throws). */
export async function openVaultKeyring(
  envelope: VaultEnvelopeV1,
  credential: VaultCredential,
): Promise<OpenedVault> {
  const payload = JSON.parse(bytesToUtf8(await openVault(envelope, credential))) as VaultPayload;
  const keyring = Keyring.import(payload.phrase);
  return { keyring, account: keyring.deriveAccount(0) };
}
