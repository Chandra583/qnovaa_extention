/**
 * Backup-quiz helpers (task 1.4.2.2).
 * The POSITIONS are public (they say nothing about the words), but they still come from the
 * CSPRNG — 🔒 rules.md bans Math.random anywhere near a security context, and "which words do
 * we make you prove you wrote down" is one.
 */

/**
 * Number of word positions the user must re-enter. 🔒 There is no skip path (rules.md §3).
 *
 * ⚠️ RAISED 3 → 6 on 2026-08-18, together with the move to 24-word seeds (1.10.4). Three words out
 * of twelve sampled a quarter of the phrase; three out of twenty-four would sample an eighth, so
 * holding the number fixed would have quietly halved the strength of the one gate standing between
 * a user and an unbacked-up wallet. Six restores the original proportion.
 *
 * ADR-029 names "the 3-word quiz" as the mitigation for the extra human cost of 24 words; that
 * parenthetical is superseded by the amendment recorded under it in architecture.md §12.
 */
export const QUIZ_WORDS = 6;

/** Picks `count` DISTINCT word positions from a phrase of `wordCount` words, ascending. */
export function pickQuizPositions(wordCount: number, count: number = QUIZ_WORDS): number[] {
  const chosen = new Set<number>();
  const buf = new Uint32Array(1);
  while (chosen.size < Math.min(count, wordCount)) {
    crypto.getRandomValues(buf);
    chosen.add((buf[0] ?? 0) % wordCount);
  }
  return [...chosen].sort((a, b) => a - b);
}

/** Renders a 1-based ordinal for the UI ("word 7"), since users don't count from zero. */
export function ordinal(index: number): string {
  return `${index + 1}`;
}
