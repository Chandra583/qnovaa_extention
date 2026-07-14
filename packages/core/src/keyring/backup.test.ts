/**
 * Backup verification + BIP-39 phrase checking (phases.md 1.4.2.2, 1.4.3).
 * 🔒 The quiz is graded IN THE WORKER and returns only pass/fail — these tests pin that
 * contract, including the fail-closed cases that stop it becoming a mnemonic oracle.
 */
import { describe, expect, it } from 'vitest';
import { Keyring, checkPhrase, normalizePhrase } from './keyring';

const TEST_MNEMONIC = 'test test test test test test test test test test test junk';
const WORDS = TEST_MNEMONIC.split(' ');

describe('Keyring.verifyBackup', () => {
  const kr = Keyring.import(TEST_MNEMONIC);

  it('accepts correct answers at the quizzed positions', () => {
    expect(kr.verifyBackup([{ index: 11, word: 'junk' }])).toBe(true);
    expect(
      kr.verifyBackup([
        { index: 0, word: 'test' },
        { index: 5, word: 'test' },
        { index: 11, word: 'junk' },
      ]),
    ).toBe(true);
  });

  it('is case- and whitespace-insensitive (users type messily)', () => {
    expect(kr.verifyBackup([{ index: 11, word: '  JUNK  ' }])).toBe(true);
  });

  it('rejects a wrong word', () => {
    expect(kr.verifyBackup([{ index: 11, word: 'test' }])).toBe(false);
  });

  it('rejects a right word at the WRONG position (order matters)', () => {
    expect(kr.verifyBackup([{ index: 0, word: 'junk' }])).toBe(false);
  });

  it('🔒 fails closed on an empty answer set (no vacuous pass)', () => {
    expect(kr.verifyBackup([])).toBe(false);
  });

  it('🔒 fails closed on an out-of-range position', () => {
    expect(kr.verifyBackup([{ index: 99, word: 'junk' }])).toBe(false);
    expect(kr.verifyBackup([{ index: -1, word: 'test' }])).toBe(false);
  });

  it('🔒 fails closed on a duplicated position (cannot answer word 11 three times)', () => {
    expect(
      kr.verifyBackup([
        { index: 11, word: 'junk' },
        { index: 11, word: 'junk' },
        { index: 11, word: 'junk' },
      ]),
    ).toBe(false);
  });

  it('🔒 reveals nothing on failure — the verdict is a bare boolean', () => {
    const verdict = kr.verifyBackup([{ index: 3, word: 'wrong' }]);
    expect(typeof verdict).toBe('boolean');
    expect(verdict).toBe(false);
  });
});

describe('checkPhrase (BIP-39 validation for import)', () => {
  it('accepts the reference test mnemonic', () => {
    const { wordValid, checksumOk } = checkPhrase(WORDS);
    expect(wordValid.every(Boolean)).toBe(true);
    expect(checksumOk).toBe(true);
  });

  it('flags words that are not in the wordlist, by position', () => {
    const words = [...WORDS];
    words[3] = 'zzzznotaword';
    const { wordValid, checksumOk } = checkPhrase(words);
    expect(wordValid[3]).toBe(false);
    expect(wordValid[0]).toBe(true);
    expect(checksumOk).toBe(false);
  });

  it('rejects a valid-words-but-bad-checksum phrase', () => {
    // every word is real BIP-39, but the checksum word is wrong
    const words = Array<string>(12).fill('test');
    const { wordValid, checksumOk } = checkPhrase(words);
    expect(wordValid.every(Boolean)).toBe(true);
    expect(checksumOk).toBe(false);
  });

  it('rejects a phrase of the wrong LENGTH (not 12 or 24 words)', () => {
    expect(checkPhrase(WORDS.slice(0, 11)).checksumOk).toBe(false); // 11 — too few
    expect(checkPhrase([...WORDS, 'test']).checksumOk).toBe(false); // 13 — between valid lengths
    expect(checkPhrase([...WORDS, ...WORDS]).checksumOk).toBe(false); // 24 real words, bad checksum
  });

  it('normalizes NFKD + case + whitespace before checking', () => {
    expect(normalizePhrase('  TEST   Junk  ')).toBe('test junk');
    expect(checkPhrase(WORDS.map((w) => w.toUpperCase())).checksumOk).toBe(true);
  });
});
