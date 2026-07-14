/**
 * ⚠️🔒 THE ONE-TIME MNEMONIC GRANT (task 1.4.2.1, ADR-012).
 *
 * `MNEMONIC { words }` is the ONLY response in the entire protocol that carries a secret. A
 * phrase the user can write down must, by definition, reach the main thread — there is no way
 * to display words without displaying them. This class is the fence around that fact, and it
 * is a pure state machine precisely so it can be exhaustively tested (the worker holds one).
 *
 * The invariants, all enforced here and all covered by negative tests in grant.test.ts:
 *   1. SINGLE-USE — at most one reveal per keyring, ever. Spent BEFORE the words are handed
 *      over, so even a throw mid-flight cannot yield a second grant.
 *   2. NEVER AFTER VERIFICATION — once the backup quiz passes, reveal is refused forever, so
 *      the grant can never be repurposed as a key-export path.
 *   3. NEVER FOR AN EXISTING WALLET — a vault that was unlocked or imported starts SPENT.
 *      The user already had the phrase; there is deliberately no "show me my seed again".
 *   4. FAIL-CLOSED — the default state is spent. You must explicitly open a window.
 *
 * 🔒 Loosening any of these turns the vault into an exfiltration oracle. rules.md §4: anything
 * key-export-shaped requires explicit founder sign-off.
 */
export class MnemonicGrant {
  /** 🔒 Fail closed: no keyring, no grant. */
  #spent = true;
  #verified = false;

  /**
   * A brand-new wallet is the ONLY case that opens the reveal window: the user has not seen
   * the phrase yet and must write it down. Unlock and import both start spent.
   */
  openFor(freshlyGenerated: boolean): void {
    this.#spent = !freshlyGenerated;
    this.#verified = !freshlyGenerated;
  }

  /** 🔒 Drops back to the closed state (worker lock / auto-lock). */
  close(): void {
    this.#spent = true;
    this.#verified = false;
  }

  /** True only inside the create→write-down window. */
  get canReveal(): boolean {
    return !this.#spent && !this.#verified;
  }

  /** True once the backup quiz has passed for this keyring. */
  get verified(): boolean {
    return this.#verified;
  }

  /**
   * 🔒 Burns the grant. Returns false if it was already spent (the caller must then refuse).
   * Call this BEFORE releasing the words, never after.
   */
  spend(): boolean {
    if (!this.canReveal) {
      return false;
    }
    this.#spent = true;
    return true;
  }

  /** Records a passing backup quiz — permanently closes the reveal path for this keyring. */
  markVerified(): void {
    this.#verified = true;
    this.#spent = true;
  }
}
