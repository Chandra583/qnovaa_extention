/**
 * Keyring — BIP-39/32/44 account management over one master seed (architecture.md §4.1),
 * via ethers v6 (ADR-004). 🔒 The mnemonic/seed is generated and held ONLY here, inside
 * the crypto worker; it never crosses the vault protocol boundary.
 */
import { HDNodeWallet, Mnemonic, getBytes } from 'ethers';
import { randomBytes } from '../crypto/random';
import {
  DESCRIPTOR_VERSION,
  SchemeByte,
  encodeDescriptor,
} from '../descriptor/descriptor';
import { signerRegistry } from '../signers/registry';
import type { Signer } from '../signers/signer';

/** BIP-44 base path for EVM chains (coin type 60; BSC shares it). */
const EVM_BASE_PATH = "m/44'/60'/0'/0";

/** A derived account's public metadata (no key material). */
export interface DerivedAccount {
  readonly index: number;
  readonly address: string;
  readonly descriptor: Uint8Array;
}

export class Keyring {
  readonly #mnemonic: Mnemonic;

  private constructor(mnemonic: Mnemonic) {
    this.#mnemonic = mnemonic;
  }

  /** Generates a fresh keyring from CSPRNG entropy (128-bit = 12 words by default). */
  static generate(strengthBits: 128 | 256 = 128): Keyring {
    return new Keyring(Mnemonic.fromEntropy(randomBytes(strengthBits / 8)));
  }

  /** Imports from a phrase; NFKD-normalized and checksum-validated by ethers. */
  static import(phrase: string): Keyring {
    const normalized = phrase.normalize('NFKD').trim().replace(/\s+/g, ' ');
    return new Keyring(Mnemonic.fromPhrase(normalized));
  }

  /** 🔒 The mnemonic phrase — SECRET, for in-worker sealing only. Never send it out. */
  get phrase(): string {
    return this.#mnemonic.phrase;
  }

  #walletAt(index: number): HDNodeWallet {
    return HDNodeWallet.fromMnemonic(this.#mnemonic, `${EVM_BASE_PATH}/${index}`);
  }

  /** Derives account `index`, returning public metadata only. */
  deriveAccount(index: number): DerivedAccount {
    const wallet = this.#walletAt(index);
    const descriptor = encodeDescriptor({
      version: DESCRIPTOR_VERSION,
      scheme: SchemeByte.Ecdsa,
      params: 0,
      flags: 0,
    });
    return { index, address: wallet.address, descriptor };
  }

  /** Builds the Signer for account `index` via the scheme registry (worker-only). */
  signerFor(index: number): Signer {
    const factory = signerRegistry.get(SchemeByte.Ecdsa);
    if (!factory) {
      throw new Error('no signer registered for ECDSA (0x00)');
    }
    return factory(getBytes(this.#walletAt(index).privateKey));
  }
}
