/**
 * 🔒 THE METRIC TEST (phases.md 1.7.2.2 / product.md success metric).
 *
 *   "Secret-leak incidents (storage/logs/telemetry): 0, verified by automated audit test."
 *
 * webauthn.spec.ts already proves the SHAPE of storage (a field-name allowlist). This test is the
 * stronger, content-level proof: create a REAL wallet, capture its REAL freshly-generated mnemonic,
 * then dump ALL of chrome.storage.local and assert that neither the phrase nor a private-key/seed
 * pattern appears anywhere at rest. If this ever fails, a real secret shipped to disk — treat as P0.
 *
 * Why it is not flaky: everything persisted is base64 (envelope.ts `bytesToBase64`). Base64 contains
 * no spaces, quotes, or long runs of hex-only characters — so every needle below is one that CANNOT
 * occur in ciphertext by chance, only in an actual plaintext leak. (The webauthn.spec scan learned
 * this the hard way: a naive substring scan hit "kek"/"seed" inside random base64. We never scan for
 * bare short words — only collision-free, delimiter-bearing, or long-hex needles.)
 */
import { expect, test } from '@playwright/test';
import {
  addAuthenticator,
  completeQuiz,
  launchExtension,
  openOnboarding,
  readMnemonic,
  storageDump,
} from './helpers';

/** Create a wallet AND return its freshly-generated words (createWallet returns only the address). */
async function createWalletCapturingWords(
  page: import('@playwright/test').Page,
  passphrase = 'e2e-pass-123',
): Promise<{ address: string; words: string[] }> {
  await page.getByTestId('goto-create').click();
  await page.getByTestId('passphrase').fill(passphrase);
  await page.getByTestId('passphrase-confirm').fill(passphrase);
  await page.getByTestId('create').click();

  const words = await readMnemonic(page);
  await page.getByTestId('wrote-it-down').click();
  await completeQuiz(page, words);

  await page.getByTestId('address').waitFor({ timeout: 20_000 });
  const address = (await page.getByTestId('address').textContent()) ?? '';
  return { address, words };
}

test('🔒 1.7.2.2 — no fragment of the real mnemonic, seed, or private key is at rest', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, true); // PRF wrap present too — more surface to leak through
    await page.reload();

    const { words } = await createWalletCapturingWords(page);
    expect(words).toHaveLength(12); // sanity: we captured a real phrase, not an empty read

    // The entire persisted state, serialized. Values are base64 strings inside JSON.
    const dump = await storageDump(page);
    const haystack = JSON.stringify(dump);

    // ── Mnemonic: only DELIMITER-BEARING needles (a space or a quote+comma can never appear inside
    //    a base64 value, so a hit is a genuine plaintext leak, never a chance collision). ──────────
    const phrase = words.join(' ');
    expect(haystack, 'the full recovery phrase must not be at rest').not.toContain(phrase);

    for (let i = 0; i < words.length - 1; i++) {
      // "word word" — a human-readable phrase leak (string form).
      expect(haystack, `adjacent word pair "${words[i]} ${words[i + 1]}" leaked (string form)`)
        .not.toContain(`${words[i]} ${words[i + 1]}`);
      // "word","word" — a JSON-array leak (["a","b",…]); quotes+comma also cannot occur in base64.
      expect(haystack, `adjacent word pair ["${words[i]}","${words[i + 1]}"] leaked (array form)`)
        .not.toContain(`"${words[i]}","${words[i + 1]}"`);
    }

    // ── Seed / private key: we never learn their values (they never leave the worker — that IS the
    //    guarantee), so we assert by PATTERN. Nothing legitimately at rest is a long hex run:
    //    salt/iv/ct/wrappedKey/credentialId/prfSalt are base64; the only hex is an 8-char descriptor.
    //    A 40+ hex run therefore cannot be anything but a leaked private key (64) or seed (128/256).
    //    P(40 hex chars in a row inside base64) = (16/64)^40 ≈ 10^-24 — never by chance. ────────────
    for (const value of Object.values(dump)) {
      expect(String(value), 'a 40+ char hex run at rest looks like a leaked seed/private key')
        .not.toMatch(/[0-9a-fA-F]{40,}/);
    }
  } finally {
    await context.close();
  }
});
