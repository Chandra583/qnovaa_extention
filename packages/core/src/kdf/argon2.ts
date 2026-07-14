/**
 * Argon2id passphrase KDF via hash-wasm (rules.md allowed source), run INSIDE
 * the worker. Derives the KEK that wraps the vault secret (architecture.md §3.1).
 * Params are stored alongside the ciphertext for future tuning (§3.1).
 */
import { argon2id } from 'hash-wasm';
import { utf8ToBytes } from '../crypto/bytes';

/** Argon2id cost parameters (memory in KiB). */
export interface Argon2Profile {
  readonly memorySize: number;
  readonly iterations: number;
  readonly parallelism: number;
}

/** 🔒 Production profile (~500ms mid-hardware). Do NOT weaken for tests — use ARGON2_TEST. */
export const ARGON2_DEFAULT: Argon2Profile = { memorySize: 65_536, iterations: 3, parallelism: 1 };

/** Deliberately-weak profile for fast unit tests ONLY (rules.md §1 Crypto). */
export const ARGON2_TEST: Argon2Profile = { memorySize: 512, iterations: 1, parallelism: 1 };

const KEK_BYTES = 32;

/** Derives a 256-bit KEK from a passphrase + salt (≥8 bytes) under `profile`. */
export async function deriveKek(
  passphrase: string,
  salt: Uint8Array,
  profile: Argon2Profile,
): Promise<Uint8Array> {
  return argon2id({
    password: utf8ToBytes(passphrase),
    salt,
    memorySize: profile.memorySize,
    iterations: profile.iterations,
    parallelism: profile.parallelism,
    hashLength: KEK_BYTES,
    outputType: 'binary',
  });
}
