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
  gotoPopup,
  launchExtension,
  openOnboarding,
  readMnemonic,
  storageDump,
  unlockPopup,
} from './helpers';

test('create → forced backup quiz → receive unlocks', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    const address = await createWallet(page);
    expect(address).toMatch(/^0x[0-9a-fA-F]{40}$/);
    // 🔒 `netEra` records the default-network regime this wallet was set up under (ADR-027).
    expect((await storageDump(page))[META_KEY]).toBe(
      JSON.stringify({ backupVerified: true, netEra: 'v2' }),
    );

    // 🔒 FR-1.2: receive is gated on backup verification, and only the quiz opens it.
    await unlockPopup(page, extensionId);
    await expect(page.getByTestId('receive-state')).toHaveText('Backed up');
  } finally {
    await context.close();
  }
});

test('🔒 refusing the quiz persists NOTHING — across a popup reopen there is no wallet at all', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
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
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    await page.getByTestId('goto-create').click();
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('passphrase-confirm').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    const words = await readMnemonic(page);
    await page.getByTestId('wrote-it-down').click();

    // Answer with deliberately wrong words.
    // Sized from the real phrase, not a literal: a short array used to make `completeQuiz` fill
    // blanks, which left the submit button disabled and turned this into a timeout rather than an
    // assertion failure.
    await completeQuiz(page, Array<string>(words.length).fill('abandon'));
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
    const page = await openOnboarding(context, extensionId);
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
    await unlockPopup(page, extensionId);
    await expect(page.getByTestId('receive-state')).toHaveText('Backed up');
  } finally {
    await context.close();
  }
});

test('import rejects a bad phrase: per-word flags, then a checksum failure', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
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
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();
    await createWallet(page);

    const before = await storageDump(page);
    expect(Object.keys(before).sort()).toEqual([PASSKEY_KEY, META_KEY, VAULT_KEY].sort());

    await unlockPopup(page, extensionId);
    await page.getByTestId('wipe').click();
    // Double confirmation: the button is inert until the exact word is typed.
    await expect(page.getByTestId('wipe-go')).toBeDisabled();
    await page.getByTestId('wipe-confirm').fill('wipe'); // wrong case
    await expect(page.getByTestId('wipe-go')).toBeDisabled();
    await page.getByTestId('wipe-confirm').fill('WIPE');
    await expect(page.getByTestId('wipe-go')).toBeEnabled();
    await page.getByTestId('wipe-go').click();

    await expect(page.getByTestId('goto-onboarding')).toBeVisible();
    expect(await storageDump(page)).toEqual({}); // 🔒 everything gone
  } finally {
    await context.close();
  }
});

test('🔒 a LOCKED-OUT user can reset and re-import — the way out does not require getting in', async () => {
  // The bug this pins: wipe used to exist only on the UNLOCKED screen. A user who forgot their
  // passphrase (or whose envelope became unopenable after the ADR-010 format change) was
  // stranded with no path forward but DevTools. A recovery path you can only reach by already
  // having recovered is not a recovery path.
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, false); // no PRF → passphrase is the only unlock
    await page.reload();

    await createWallet(page, 'the-forgotten-one');
    await gotoPopup(page, extensionId);
    await expect(page.getByTestId('lockstate')).toHaveText('Locked');

    // The user cannot unlock — wrong passphrase, forever.
    await page.getByTestId('passphrase').fill('not-the-passphrase');
    await page.getByTestId('unlock-passphrase').click();
    await expect(page.getByTestId('notice')).toContainText(/reset/i);

    // …and the way out is right there, on the locked screen.
    await page.getByTestId('reset').click();
    await expect(page.getByTestId('reset-go')).toBeDisabled(); // type-to-confirm
    await page.getByTestId('reset-confirm').fill('RESET');
    await page.getByTestId('reset-go').click();

    await expect(page.getByTestId('goto-onboarding')).toBeVisible();
    expect(await storageDump(page)).toEqual({}); // 🔒 everything gone

    // And they get back in with the 12 words they wrote down — which is the whole point.
    await openOnboarding(context, extensionId).then(async (tab) => {
      await tab.getByTestId('goto-import').click();
      await tab.getByTestId('phrase').fill(TEST_MNEMONIC);
      await tab.getByTestId('phrase').blur();
      await tab.getByTestId('passphrase').fill('a-brand-new-passphrase');
      await tab.getByTestId('import').click();
      await expect(tab.getByTestId('address')).toHaveText(TEST_ADDRESS_0, { timeout: 20_000 });
    });
  } finally {
    await context.close();
  }
});

test('🔒 the mnemonic never reaches storage, and there is no copy button', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    await page.getByTestId('goto-create').click();
    await page.getByTestId('passphrase').fill('e2e-pass-123');
    await page.getByTestId('passphrase-confirm').fill('e2e-pass-123');
    await page.getByTestId('create').click();
    const words = await readMnemonic(page);
    expect(words).toHaveLength(24); // 🔒 ADR-029: new wallets are 24 words

    // 🔒 rules.md §1: copy-to-clipboard for the mnemonic is forbidden. Assert it is ABSENT.
    const copyButtons = page.getByRole('button', { name: /copy/i });
    await expect(copyButtons).toHaveCount(0);

    await page.getByTestId('wrote-it-down').click();
    await completeQuiz(page, words);
    await page.getByTestId('address').waitFor({ timeout: 20_000 });

    // 🔒 The mnemonic must not survive into chrome.storage.
    //
    // NOTE ON HOW THIS IS CHECKED: do NOT substring-scan the raw dump for each word. The
    // ciphertext is base64, so a 3–5 letter BIP-39 word ("zoo", "abuse") will eventually appear
    // inside it BY CHANCE — that makes the test flaky, and a security test that fails at random
    // is one people learn to ignore or delete. We assert the invariant structurally instead:
    // every stored value is either public metadata or opaque base64, and nothing anywhere has
    // the SHAPE of a mnemonic (space-separated lowercase words).
    const dump = await storageDump(page);
    const values = Object.values(dump).map(String);

    for (const value of values) {
      // A mnemonic is the only thing here that would ever be a run of spaced lowercase words.
      expect(value).not.toMatch(/\b(?:[a-z]{3,8} ){2}[a-z]{3,8}\b/);
    }
    // The full phrase, exactly — impossible to hit by chance, so a direct check is safe.
    expect(JSON.stringify(dump)).not.toContain(words.join(' '));

    // And each word must not appear as a standalone token in any *parsed* field value.
    const envelope = JSON.parse(dump[VAULT_KEY] as string) as Record<string, unknown>;
    const flat = JSON.stringify(envelope);
    for (const word of new Set(words)) {
      expect(flat).not.toMatch(new RegExp(`"${word}"`)); // never a bare string field
    }
  } finally {
    await context.close();
  }
});

test('the derivation rail explains where the words came from, and the done screen names the scheme', async () => {
  const { context, extensionId } = await launchExtension();
  try {
    const page = await openOnboarding(context, extensionId);
    await addAuthenticator(page, true);
    await page.reload();

    // Walk to the write-down screen by hand — createWallet() blows past it.
    await page.getByTestId('goto-create').click();
    await page.getByTestId('passphrase').fill('correct horse battery');
    await page.getByTestId('passphrase-confirm').fill('correct horse battery');
    await page.getByTestId('create').click();
    await expect(page.getByTestId('mnemonic')).toBeVisible({ timeout: 20_000 });

    // The rail is present and OUTSIDE the phrase list — the words must stay clean, because
    // helpers.readMnemonic reads <li> inner text and every quiz in every spec depends on it.
    await expect(page.getByTestId('derivation-rail')).toBeVisible();
    expect(await page.getByTestId('mnemonic').locator('[data-testid="derivation-rail"]').count()).toBe(0);
    const words = await page.getByTestId('mnemonic').locator('li').allInnerTexts();
    expect(words).toHaveLength(24); // 🔒 ADR-029: new wallets are 24 words
    for (const word of words) expect(word).toMatch(/^[a-z]+$/);

    // 🔒 The rail must not leak anything writable-down. It names BIP-39, not a seed.
    await expect(page.getByTestId('derivation-rail')).toContainText('BIP-39');

    await page.getByTestId('wrote-it-down').click();
    await completeQuiz(page, words);

    // Done screen: the scheme that actually derived the address, from the descriptor.
    await expect(page.getByTestId('address')).toHaveText(/^0x[0-9a-fA-F]{40}$/, { timeout: 20_000 });
    await expect(page.getByTestId('done-scheme')).toHaveText('ECDSA');
    await expect(page.getByTestId('open-wallet')).toBeVisible();

    // 🔒 The badge is a SIBLING of the address, never inside it — four webauthn assertions
    // compare that element's textContent against the popup.
    expect(await page.getByTestId('address').locator('[data-testid="done-scheme"]').count()).toBe(0);
    await expect(page.getByTestId('address')).toHaveText(/^0x[0-9a-fA-F]{40}$/);

    // 🔒 And none of this persisted anything new.
    const dump = await storageDump(page);
    expect(Object.keys(dump).sort()).toEqual([PASSKEY_KEY, META_KEY, VAULT_KEY].sort());

    // 🔒 "Open my wallet" has TWO correct outcomes and one forbidden one.
    //   - popup opened  → the tab dismisses itself (the point of the button)
    //   - popup refused → the tab STAYS, still showing how to reach the wallet by hand
    // The forbidden outcome is an open page with no way forward. Assert that, not one branch:
    // whether openPopup() succeeds depends on the harness, and an earlier version of this test
    // used a fixed 300ms wait and raced the close.
    await page.getByTestId('open-wallet').click();
    const dismissed = await page
      .waitForEvent('close', { timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    if (!dismissed) {
      await expect(page.getByText(/Pin QNovaa to your toolbar/)).toBeVisible();
      await expect(page.getByTestId('address')).toHaveText(/^0x[0-9a-fA-F]{40}$/);
    }
  } finally {
    await context.close();
  }
});
