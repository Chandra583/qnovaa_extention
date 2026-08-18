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
import { hkdf } from '../kdf/hkdf';
import { accountLabel } from '../kdf/labels';
import { signerRegistry } from '../signers/registry';
import type { Signer } from '../signers/signer';
import { zeroize } from '../vault/zeroize';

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

  /**
   * Generates a fresh keyring from CSPRNG entropy — 🔒 **256-bit = 24 words by default** (ADR-029).
   *
   * 🔒 THIS DEFAULT IS A ONE-WAY DOOR, which is why it is 256 and not 128. The master seed is the
   * entropy CEILING for every key this wallet will ever derive: every scheme comes from this one
   * seed through HKDF (`#schemeSeed` below), and HKDF cannot manufacture entropy that was never
   * there. It is fixed at creation and can never be raised afterwards — not by an update, not by
   * the user. 128-bit is NIST Level 1 and remains quantum-acceptable; 256-bit is Level 5 at zero
   * cryptographic cost. The only cost is human: twelve more words to write down.
   *
   * ⚠️ `128` is still accepted as an explicit argument so the lower-entropy path stays testable and
   * so nothing silently changes meaning — but no caller passes it. `createVault` takes the default,
   * and there is deliberately NO user-facing option to create a 12-word wallet (founder decision
   * 2026-08-18): an irreversible downgrade behind a friendly label is a trap, not a choice. Import
   * still accepts 12 words, so every existing wallet keeps working.
   */
  static generate(strengthBits: 128 | 256 = 256): Keyring {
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

  /**
   * Builds the ECDSA Signer for account `index` via the scheme registry (worker-only).
   *
   * 🔒 The hardcoded `SchemeByte.Ecdsa` is deliberate, and generalising it naively is a FUND-LOSS
   * bug. It passes a secp256k1 PRIVATE KEY to the factory. `MlDsaSigner`'s constructor expects a
   * keygen SEED. Both are 32 bytes, so `@noble` would not throw — it would silently produce a
   * valid-but-wrong keypair. Non-ECDSA schemes go through `signerForScheme()` below, which
   * DERIVES a seed instead of reusing a key. See the negative test in keyring.test.ts.
   */
  signerFor(index: number): Signer {
    const factory = signerRegistry.get(SchemeByte.Ecdsa);
    if (!factory) {
      throw new Error('no signer registered for ECDSA (0x00)');
    }
    return factory(getBytes(this.#walletAt(index).privateKey));
  }

  /**
   * 🔒 Derives the 32-byte keygen seed for a non-ECDSA scheme, domain-separated by the central
   * label registry (architecture.md §4.1) — the first real caller of `accountLabel()`.
   *
   * The ikm is the BIP-39 MASTER SEED, not the vault secret. The vault secret is random, so a key
   * derived from it would not survive restore-from-phrase — and the manifest's own claim ("your
   * recovery phrase already covers post-quantum accounts") would be false. Async because HKDF is
   * WebCrypto.
   */
  async #schemeSeed(scheme: SchemeByte, index: number): Promise<Uint8Array> {
    const master = getBytes(this.#mnemonic.computeSeed()); // 64 B, 🔒 secret
    try {
      return await hkdf(master, accountLabel(scheme, index), 32);
    } finally {
      zeroize(master);
    }
  }

  /**
   * Builds the Signer for an arbitrary `scheme` (worker-only). Additive: `signerFor()` above is
   * the transaction path and stays synchronous and ECDSA-only — this does not refactor a signing
   * path that works.
   *
   * 🔒 Non-ECDSA schemes are TESTNET-ONLY demonstration signers (ADR-022). This method mints no
   * descriptor and no address; it does not make the scheme spendable.
   */
  async signerForScheme(scheme: SchemeByte, index: number): Promise<Signer> {
    if (scheme === SchemeByte.Ecdsa) {
      return this.signerFor(index);
    }
    const factory = signerRegistry.get(scheme);
    if (!factory) {
      throw new Error(`no signer registered for scheme 0x${scheme.toString(16).padStart(2, '0')}`);
    }
    const seed = await this.#schemeSeed(scheme, index);
    try {
      return factory(seed);
    } finally {
      zeroize(seed);
    }
  }
}
