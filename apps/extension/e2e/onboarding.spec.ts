/**
 * Onboarding e2e (phases.md 1.4 DONE, verbatim):
 *   "create → forced backup quiz → receive unlocks; import of a known test mnemonic yields
 *    expected address 0; refusing the quiz keeps receive locked across popup reopen."
 */
import { expect, test } from '@playwright/test';
import {
  META_KEY,
  PASSKEY_KEY,
  TEST_ADDRESS_0,
  TEST_MNEMONIC,
  VAULT_KEY,
  addAuthenticator,
  completeQuiz,
  createWallet,
  launchExtension,
  openPopup,
  readMnemonic,
  storageDump,
} from './helpers';

test('create → forced backup quiz → receive unlocks', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openPopup(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    const address = await createWallet(page);
    expect(address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    // 🔒 FR-1.2: receive is gated on backup verification, and only the quiz opens it.
    await expect(page.getByTestId('receive-state')).toHaveText('receive: unlocked (backup verified)');

    const dump = await storageDump(page);
    expect(dump[META_KEY]).toBe(JSON.stringify({ backupVerified: true }));
  } finally {
    await context.close();
  }
});

test('🔒 refusing the quiz persists NOTHING — across a popup reopen there is no wallet at all', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openPopup(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    await page.getByTestId('goto-create').click();
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('passphrase-confirm').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    await readMnemonic(page); // the words were shown…

    // …and the user walks away without completing the quiz.
    // 🔒 phases.md 1.4.2.3: nothing is persisted until the quiz passes, so a wallet the user
    // never wrote down cannot exist on the device.
    const beforeReload = await storageDump(page);
    expect(beforeReload[VAULT_KEY]).toBeUndefined();
    expect(beforeReload[META_KEY]).toBeUndefined();

    await page.reload();
    // Back at Welcome — no vault, therefore no receive. Stronger than "receive stays locked".
    await expect(page.getByTestId('goto-create')).toBeVisible();
    await expect(page.getByTestId('receive-state')).toHaveCount(0);
    expect((await storageDump(page))[VAULT_KEY]).toBeUndefined();
  } finally {
    await context.close();
  }
});

test('🔒 a wrong quiz answer does NOT unlock or persist — and the quiz can be retried', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openPopup(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    await page.getByTestId('goto-create').click();
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('passphrase-confirm').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    const words = await readMnemonic(page);
    await page.getByTestId('wrote-it-down').click();

    // Answer with deliberately wrong words.
    await completeQuiz(page, Array<string>(12).fill('abandon'));
    await expect(page.getByTestId('notice')).toContainText('not right');
    expect((await storageDump(page))[VAULT_KEY]).toBeUndefined(); // 🔒 still nothing on disk

    // Retrying with the correct words works — the flow is strict, not hostile.
    await completeQuiz(page, words);
    await expect(page.getByTestId('address')).toHaveText(/^0x[0-9a-fA-F]{40}$/, { timeout: 20_000 });
  } finally {
    await context.close();
  }
});

test('import of the known test mnemonic yields the reference address 0', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openPopup(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    await page.getByTestId('goto-import').click();
    await page.getByTestId('phrase').fill(TEST_MNEMONIC);
    await page.getByTestId('phrase').blur();
    await expect(page.getByTestId('phrase-ok')).toBeVisible();

    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('import').click();

    await expect(page.getByTestId('address')).toHaveText(TEST_ADDRESS_0, { timeout: 20_000 });
    // Import implies backup — the user already holds the phrase.
    await expect(page.getByTestId('receive-state')).toHaveText('receive: unlocked (backup verified)');
  } finally {
    await context.close();
  }
});

test('import rejects a bad phrase: per-word flags, then a checksum failure', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openPopup(context, extensionId);
    await page.getByTestId('goto-import').click();

    // A word that is not in the BIP-39 list is flagged BY POSITION.
    await page.getByTestId('phrase').fill(TEST_MNEMONIC.replace('junk', 'zzzznotaword'));
    await page.getByTestId('phrase').blur();
    await expect(page.getByTestId('bad-words')).toContainText('word 12');

    // All-real words, wrong checksum → distinct error.
    await page.getByTestId('phrase').fill(Array<string>(12).fill('test').join(' '));
    await page.getByTestId('phrase').blur();
    await expect(page.getByTestId('bad-checksum')).toBeVisible();
    await expect(page.getByTestId('import')).toBeDisabled();
  } finally {
    await context.close();
  }
});

test('wipe: type-to-confirm erases the envelope, meta, and credential (1.4.4)', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openPopup(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();
    await createWallet(page);

    const before = await storageDump(page);
    expect(Object.keys(before).sort()).toEqual([PASSKEY_KEY, META_KEY, VAULT_KEY].sort());

    await page.getByTestId('wipe').click();
    // Double confirmation: the button is inert until the exact word is typed.
    await expect(page.getByTestId('wipe-go')).toBeDisabled();
    await page.getByTestId('wipe-confirm').fill('wipe'); // wrong case
    await expect(page.getByTestId('wipe-go')).toBeDisabled();
    await page.getByTestId('wipe-confirm').fill('WIPE');
    await expect(page.getByTestId('wipe-go')).toBeEnabled();
    await page.getByTestId('wipe-go').click();

    await expect(page.getByTestId('goto-create')).toBeVisible();
    expect(await storageDump(page)).toEqual({}); // 🔒 everything gone
  } finally {
    await context.close();
  }
});

test('🔒 the mnemonic never reaches storage, and there is no copy button', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openPopup(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    await page.getByTestId('goto-create').click();
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('passphrase-confirm').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    const words = await readMnemonic(page);
    expect(words).toHaveLength(12);

    // 🔒 rules.md §1: copy-to-clipboard for the mnemonic is forbidden. Assert it is ABSENT.
    const copyButtons = page.getByRole('button', { name: /copy/i });
    await expect(copyButtons).toHaveCount(0);

    await page.getByTestId('wrote-it-down').click();
    await completeQuiz(page, words);
    await page.getByTestId('address').waitFor({ timeout: 20_000 });

    // 🔒 Not one mnemonic word survives into chrome.storage.
    const dump = JSON.stringify(await storageDump(page));
    for (const word of new Set(words)) {
      expect(dump).not.toContain(word);
    }
    expect(dump).not.toContain(words.join(' '));
  } finally {
    await context.close();
  }
});
