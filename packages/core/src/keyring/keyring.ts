/**
 * Keyring — BIP-39/32/44 account management over one master seed (architecture.md §4.1),
 * via ethers v6 (ADR-004). 🔒 The mnemonic/seed is generated and held ONLY here, inside
 * the crypto worker; it never crosses the vault protocol boundary.
 */
import { HDNodeWallet, LangEn, Mnemonic, getBytes } from 'ethers';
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

/** Per-word + checksum verdict for a draft import phrase (task 1.4.3). */
export interface PhraseCheck {
  /** One flag per submitted word: is it in the BIP-39 English list? */
  readonly wordValid: readonly boolean[];
  /** Whether the whole phrase passes the BIP-39 checksum (length + entropy). */
  readonly checksumOk: boolean;
}

/** Normalizes a phrase the way BIP-39 requires (NFKD, single-spaced, trimmed). */
export function normalizePhrase(phrase: string): string {
  return phrase.normalize('NFKD').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Validates a DRAFT import phrase (task 1.4.3): per-word membership of the BIP-39 English
 * wordlist, plus the checksum over the whole phrase.
 *
 * 🔒 This lives in core (worker-only) on purpose: the 2048-word list ships with ethers, and
 * importing ethers into the popup would put BIP-39 machinery on the main thread and break the
 * boundary proven in 1.2. The popup sends the draft words IN and gets back booleans — secrets
 * only ever travel inward.
 */
export function checkPhrase(words: readonly string[]): PhraseCheck {
  const wordlist = LangEn.wordlist();
  const wordValid = words.map((w) => wordlist.getWordIndex(normalizePhrase(w)) !== -1);
  const complete = words.length === 12 || words.length === 24;
  const checksumOk =
    complete &&
    wordValid.every(Boolean) &&
    Mnemonic.isValidMnemonic(normalizePhrase(words.join(' ')));
  return { wordValid, checksumOk };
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

  /** The individual mnemonic words. 🔒 Same secrecy as `phrase` — worker-only. */
  get words(): readonly string[] {
    return this.#mnemonic.phrase.split(' ');
  }

  /**
   * 🔒 Verifies backup-quiz answers INSIDE the worker (task 1.4.2.2). The popup submits
   * {position, word} pairs and learns only pass/fail — it is never told the correct words,
   * so a compromised popup cannot turn the quiz into a mnemonic oracle.
   * Fails closed: no answers, a duplicate position, or an out-of-range position → false.
   */
  verifyBackup(answers: readonly { readonly index: number; readonly word: string }[]): boolean {
    const words = this.words;
    if (answers.length === 0) {
      return false;
    }
    const seen = new Set<number>();
    for (const { index } of answers) {
      if (index < 0 || index >= words.length || seen.has(index)) {
        return false;
      }
      seen.add(index);
    }
    return answers.every(({ index, word }) => words[index] === normalizePhrase(word));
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
