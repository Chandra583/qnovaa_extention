/**
 * Build identity and the beta feedback channel (phases.md 1.8.3).
 *
 * 🔒 NO third-party feedback widget, ever. The popup is a surface that can hold an unlocked vault,
 * and rules.md §1 bans third-party scripts and analytics there — so "feedback" here is a plain
 * outbound `<a href>` and nothing else. No SDK, no iframe, no embedded form. That constraint is
 * why this module hands back a string instead of mounting something.
 *
 * 🔒 Nothing about the wallet travels with the link. The href is rendered VERBATIM from the value
 * below — no address, no chainId, no balance appended at the call site. The address is the user's
 * pseudonymous identity (SECURITY.md A7), and clicking "send feedback" is not consent to hand it
 * to whoever runs the form. `app.test.ts` pins this; if you ever reach for a query parameter here,
 * you are writing the analytics rules.md forbids.
 *
 * 🔒 Main-thread only (ADR-014) — same rule as `config/chains.ts`: `chrome.*` never reaches core.
 */

/** Reported when the manifest is unreachable: vitest/node, or any non-extension host. */
const DEV_VERSION = '0.0.0-dev';

/**
 * The running build's version.
 *
 * Read from the SHIPPED manifest rather than a build-time constant. manifest.json is the
 * hand-audited single source of truth (ADR-003), and a copy injected at bundle time would be a
 * second home for the number — which is somewhere for it to drift from what the store actually
 * serves. A tester who reports "I'm on 0.1.2" has to be reporting the build Chrome installed, or
 * the version display is worse than none. `getManifest()` requires no permission, so reading the
 * truth costs nothing in the manifest.
 */
export function appVersion(): string {
  if (typeof chrome === 'undefined') {
    return DEV_VERSION;
  }
  const version = chrome.runtime?.getManifest?.().version;
  return typeof version === 'string' && version.trim() !== '' ? version : DEV_VERSION;
}

/**
 * The beta feedback destination, or `undefined` when this build has none configured.
 *
 * `undefined` is a first-class answer, not a failure: the About block then renders no link at all.
 * A missing channel must never degrade into a dead link in a wallet — a broken support path is
 * worse than a visibly absent one, because the tester assumes their report went somewhere.
 */
export function feedbackUrl(): string | undefined {
  const raw = import.meta.env.VITE_FEEDBACK_URL;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (trimmed === '') {
    return undefined;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return undefined;
  }
  // 🔒 https ONLY. An href in the popup is a navigation primitive on a surface that can hold an
  // unlocked vault: `javascript:` is script execution, `data:` is an attacker-authored page living
  // in our origin's shadow. This value comes from the build environment today — but the check is
  // one line, the failure mode is total, and rules.md §4 says take the more restrictive path.
  return parsed.protocol === 'https:' ? parsed.toString() : undefined;
}
