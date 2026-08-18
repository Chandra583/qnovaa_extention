/**
 * The derivation rail — what actually happens when a wallet is created.
 *
 * WHY THIS EXISTS: a reasonable person looks at a wall of words and asks "is that the post-quantum
 * part?". It is not. The words are BIP-39 — entropy encoded against a 2048-word list (256 bits for
 * a 24-word phrase, 128 for a legacy 12-word one; the figure is derived, never hardcoded).
 * What makes them interesting is what comes *after*: one seed derives BOTH the ECDSA account that
 * holds funds today AND the ML-DSA-44 key PQ Lab uses. That is the product's whole thesis, and
 * until now onboarding never said it.
 *
 * 🔒 THIS COMPONENT NEVER RECEIVES A SECRET. It takes a stage name and a word count. The bit
 * pattern it renders is DECORATIVE — generated here, unrelated to the real entropy, and never
 * displayed anywhere it could be mistaken for a backup. Do not "improve" this by passing the real
 * entropy or seed in to make it authentic; that would put key material into the DOM of the one
 * screen an attacker most wants to read (rules.md PD-1).
 *
 * 🔒 REDUCED MOTION IS NOT AUTOMATIC HERE. `styles.css`'s `prefers-reduced-motion` block kills CSS
 * `animation`/`transition` with `!important`, but Framer Motion writes inline styles and ignores
 * it entirely. Every animated node below consults `useReducedMotion()` and renders its resting
 * state instead. "Motion sickness is not a design opinion" — styles.css:742.
 */
import { useMemo, type ReactElement } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

/** Which part of the story to show. `full` adds the two derived keys. */
export type RailStage = 'phrase' | 'full';

interface Props {
  readonly stage: RailStage;
  /** Word count, for the label only — never the words themselves. */
  readonly wordCount: number;
}

/** House motion, matched to styles.css: 0.26s / 0.32s on cubic-bezier(0.2, 0.8, 0.2, 1). */
const EASE = [0.2, 0.8, 0.2, 1] as const;

/**
 * A decorative bit pattern. 🔒 Deliberately NOT the real entropy — see the file header. Derived
 * from a fixed string so it is stable across renders and cannot be mistaken for live key material.
 */
function decorativeBits(count: number): string {
  let out = '';
  for (let i = 0; i < count; i++) out += ((i * 7 + (i % 3) * 5) % 2 === 0 ? '0' : '1');
  return out;
}

interface StepProps {
  readonly index: number;
  readonly label: string;
  readonly detail: string;
  readonly mono?: string;
  readonly still: boolean;
}

function Step({ index, label, detail, mono, still }: StepProps): ReactElement {
  return (
    <motion.li
      className="rail__step"
      initial={still ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={still ? { duration: 0 } : { duration: 0.26, delay: index * 0.12, ease: EASE }}
    >
      <span className="rail__label">{label}</span>
      {mono !== undefined && <span className="rail__mono">{mono}</span>}
      <span className="rail__detail">{detail}</span>
    </motion.li>
  );
}

/**
 * Renders the derivation as a short vertical rail. On the write-down screen it stops at the seed;
 * on the done screen it shows the branch into two keys — which is the answer to "which algorithm
 * made my address".
 */
export function DerivationRail({ stage, wordCount }: Props): ReactElement {
  const still = useReducedMotion() === true;
  const bits = useMemo(() => decorativeBits(32), []);

  return (
    <div className="rail" data-testid="derivation-rail">
      <ol className="rail__steps">
        <Step
          index={0}
          still={still}
          label="Random bits"
          mono={bits}
          detail={`${wordCount === 24 ? '256' : '128'} bits from your browser's cryptographic random source.`}
        />
        <Step
          index={1}
          still={still}
          label="Your recovery phrase"
          detail={`Those bits encoded as ${String(wordCount)} words (BIP-39). The words ARE the bits — nothing is stored.`}
        />
        <Step
          index={2}
          still={still}
          label="One seed"
          detail="The phrase stretches into a single 64-byte seed. Everything below comes from it."
        />
        {stage === 'full' && (
          <>
            <Step
              index={3}
              still={still}
              label="ECDSA secp256k1"
              detail="Derives the address above — this is what holds funds today."
            />
            <Step
              index={4}
              still={still}
              label="ML-DSA-44 (FIPS 204)"
              detail="Derived from the same seed. Post-quantum, ready in PQ Lab on testnet."
            />
          </>
        )}
      </ol>
    </div>
  );
}
