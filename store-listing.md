---
title: Chrome Web Store listing — paste-ready
type: release
status: draft
updated: 2026-08-03
tags: [qnovaa, release, store, 1.8.1]
---

# Chrome Web Store listing (task 1.8.1)

> ✅ **PUBLISHED 2026-08-17 — v0.1.2 is LIVE.**
> `https://chromewebstore.google.com/detail/qnovaa-wallet/jdgfohjnjiablckckellpcjnkoopkplm`
>
> 🔒 **THE LIVE ITEM IS `jdgfohjnjiablckckellpcjnkoopkplm`** (publisher `pratulshekar@gmail.com`). There are **two** items in the dashboard and only this one is
> real. The other, `aiodihjedkfllakfkncmlpbdilfbbpbb`, is the **abandoned v0.1.1** rejected on
> 2026-08-07 — do not upload to it, do not appeal it.
>
> ⚠️ The new item means a **new extension ID**. Nothing referenced the old one (verified across
> both repos). The site's `constants.js` `chromeStore` is now **set to the URL above**, so every
> InstallCta is a real "Add to Chrome" button; it was `null` until approval, which rendered a
> disabled "coming to the Chrome Web Store" chip rather than a dead link.
>
> ⚠️ A new item also means **nothing carries over**. Every listing and privacy field was re-entered
> from scratch, including the privacy-policy URL — the exact field the v0.1.1 rejection was about.

Companion to [[RELEASE]]. That file owns the **Privacy practices** tab (single purpose, permission
justification, host permissions, remote code) — do not duplicate it here. This file owns the
**Store listing** tab: the public-facing copy, the screenshots, and the certification answers.

> 🔒 **Every claim below was checked against what actually ships on 2026-08-03.** The constraints
> are [[rules]] §3 and ADR-025: *quantum-**ready**, never quantum-proof* · never "verified
> on-chain" for **any** PQ scheme · FIPS 206 / FALCON is not mentioned at all (draft, and
> descheduled — ADR-023) · funds are secured by **ECDSA**, and the copy says so out loud.
> If you edit this, re-check it against `SECURITY.md` §3 before uploading.

---

## 1. Store listing fields

| Field | Value |
|---|---|
| **Name** | `QNovaa Wallet` |
| **Summary** (132 max) | `Self-custody multi-chain wallet with passkey unlock. Quantum-ready: sign with real ML-DSA-44 post-quantum crypto on testnet.` (124 / 132) |
| **Category** | Productivity *(Chrome has no Finance/Crypto category; Productivity is what comparable wallets use)* |
| **Language** | English (United States) |
| **Privacy policy URL** | `https://qnovaa.com/privacy` — ⚠️ must be LIVE before submitting; the store rejects a wallet without a reachable policy |
| **Support / homepage** | `https://qnovaa.com` |

The summary is byte-identical to `manifest.json`'s `description`. Keep them in sync — a reviewer
comparing the two is the cheapest possible red flag to avoid.

---

## 2. Detailed description — paste verbatim

```
Most crypto wallets contain no post-quantum code at all. QNovaa runs it.

Open PQ Lab and produce a real ML-DSA-44 signature — NIST FIPS 204, a finalised post-quantum
standard — on your own device, keyed from your own recovery phrase. The wallet verifies it offline
and shows it beside a classical ECDSA signature over the same message: 2,420 bytes against 65. Not
a roadmap. Not a screenshot. Cryptography you run yourself and check with your own eyes.


ONE SEED, EVERY ERA

The words you write down today already derive post-quantum keys. Same phrase, no new backup,
no migration waiting for you later.

That is not a slogan — it is the architecture. Every account carries a crypto-agility descriptor
naming its scheme. The signing interface returns a bundle of signatures rather than a single one,
so adding an algorithm is an addition, not a rewrite. Setup shows you the whole derivation as it
happens: 256 bits of entropy, twenty-four words, one seed, then both keys.


WHY IT MATTERS NOW

A quantum computer that breaks today's signatures does not exist yet. When one does, every public
key ever exposed on a blockchain becomes a target — and blockchains never forget. Coins sitting at
an address whose public key is already published are exposed retroactively. The migration has to
start before it is urgent, which means the engineering has to be real before the marketing is.


WHAT YOU CAN DO TODAY

• Create a wallet with a 24-word recovery phrase, or import a 12- or 24-word one
• Unlock with Touch ID / Windows Hello / a security key, backed by a passphrase you always set
• Send BNB and BEP-20 tokens on BNB Smart Chain
• View balances across BNB Chain, Ethereum and Polygon
• Preview every transaction before you sign: the decoded action in plain language, the recipient,
  the amount, the maximum fee, and a simulation that tells you whether it would revert
• A clear warning before granting any unlimited token approval
• Incoming transfers, off by default until you turn them on

Your keys never leave your device. Generated locally, encrypted with AES-256-GCM, unlocked with
your passkey. The decrypted vault lives only inside a dedicated Web Worker and is destroyed the
moment you close the popup. No account, no sign-up, no server that could hold your funds.


PRECISELY WHAT SHIPS

Post-quantum signing runs alongside ECDSA, not underneath it. Your funds are ECDSA-secured today.
PQ Lab signs messages, not transactions — it holds no funds and has no address. Nothing
post-quantum is verified on any blockchain by QNovaa, and it runs on BNB testnet only, enforced in
the cryptographic core rather than by a setting.

So we say quantum-READY, and we mean it literally. Anyone selling you "quantum-proof" for a wallet
holding real money on a public chain today is describing something that does not exist.


PERMISSIONS

One permission: storage, so your encrypted vault survives a browser restart. No host permissions,
no content scripts, no reading web pages, nothing exposed to the sites you visit. No analytics and
no telemetry enabled by default.


EARLY RELEASE

The independent third-party security review has not happened yet — it is the gate before any
post-quantum path touches real funds. Treat mainnet accordingly, and please do not store more than
you would be comfortable losing while the wallet is this young.

Full technical detail and the complete caveats list: https://qnovaa.com
```

**Word choices that are load-bearing — do not "tighten" them:**
- "**final standard**" for FIPS 204 — true. Never write that of FIPS 206.
- "**verify it offline**" / "nothing post-quantum is verified on any blockchain" — ADR-025.
- "**Your funds are secured by ECDSA today**" — the single most important sentence in the listing.
  It is what makes the rest of the post-quantum copy honest rather than misleading.
- No mention of FALCON, SLH-DSA, ML-KEM, guardian recovery, or the token. None of them ship.

---

## 3. Screenshots — ✅ READY in `brand/store/screenshots/`

**Five, all exactly 1280×800, upload in numbered order.** Captured 2026-08-04, composited onto a
`#0a0d18` canvas (the popup's own background, so the padding is invisible).

| File | Caption to paste |
|---|---|
| `1-overview.png` | `Built to change its cryptography without changing your address.` |
| `2-pqlab-intro.png` | `A real post-quantum signature, produced and checked on your device.` |
| `3-pqlab-result.png` | `ECDSA and ML-DSA-44 over the same message — both verified in-wallet.` |
| `4-wallet.png` | `Your balances across BNB Chain, Ethereum and Polygon.` |
| `5-send.png` | `Send BNB and BEP-20 tokens on BNB Smart Chain.` |

⚠️ **Known imperfections — shippable, worth improving in the next version:**
- `4-wallet.png` shows **Mainnet** selected with all balances at `0.0`. Honest, but a weak sell.
  Re-shoot on testnet with a funded account.
- `5-send.png` is the **empty** Send form. It does not show the preview, simulation verdict, or fee
  breakdown — which is the strongest trust signal the wallet has. Re-shoot with the form filled and
  Review clicked.
- The unlimited-approval warning is **not** captured at all. That is the shot reviewers respond to.
- A 6th shot (`Screenshot … 10.29.04`) was **excluded**: it shows `v0.0.1`, from the stale build
  Chrome was holding before the reload.

<details><summary>Original capture instructions (for re-shoots)</summary>

Capture on a **clean profile** with the release build loaded, on **BNB testnet**, using a throwaway
wallet. 🔒 Never screenshot a wallet holding real funds, and never capture a recovery phrase — the
onboarding shot must be the phrase screen with the words **blurred or a decoy**, or skip that step.

| # | Screen | Caption (store allows one per shot) |
|---|---|---|
| 1 | Wallet home — balances across chains | `Your balances across BNB Chain, Ethereum and Polygon.` |
| 2 | Send preview — decoded action, recipient, fee, simulation verdict | `See exactly what you are signing, before you sign it.` |
| 3 | **PQ Lab** — the length-2 bundle, both signatures marked verified | `A real ML-DSA-44 post-quantum signature, verified on your device.` |
| 4 | Unlock — passkey prompt | `Unlock with Touch ID, Windows Hello or a security key.` |
| 5 | Unlimited-approval warning | `A clear warning before you grant unlimited token access.` |

Shot 3 is the differentiator — make it the one that reads best. Shot 5 is the one that signals
*this team thinks about user safety*, which matters more to a reviewer than the crypto story.

</details>

Promo tiles are already built in `brand/store/` — upload the `-white-bg` or `-purple-bg` variants,
**never** `-transparent` (see `brand/README.md`).

---

## 4. Data-usage certification — the decision, and my recommendation

[[RELEASE]] flags this as the one place a careless "we collect nothing" would be **false**, and
leaves the call to you. Here is the call laid out.

**The fact that forces it:** the history proxy is *our* server, it receives wallet addresses
correlated with IP addresses, and since ADR-020 it is **on by default**. That is first-party data
collection, however thin.

### Answer these as follows

| Tab question | Answer |
|---|---|
| Does this item collect or use user data? | **Yes** |
| — Personally identifiable information | No |
| — Health / financial / payment info | **No** — see the note below, it is genuinely No |
| — Authentication information | No |
| — Personal communications | No |
| — Location | No |
| — Web history | No |
| — User activity | **Yes** — the proxy sees which address you queried and when |
| — Website content | No |
| I do not sell or transfer user data to third parties, apart from the approved use cases | ✅ tick |
| I do not use or transfer user data for purposes unrelated to my item's single purpose | ✅ tick |
| I do not use or transfer user data to determine creditworthiness or for lending purposes | ✅ tick |

**On "financial info": answer No, and be able to defend it.** Google means payment instruments —
card numbers, bank credentials. A public blockchain address is not one, we never see a private key,
and we handle no payments. If a reviewer pushes back, the answer is the proxy's closed-relay
design, below.

**What to say in the justification box:**

> Incoming transaction history is fetched through a QNovaa-operated relay so that the shared
> explorer API key stays server-side rather than shipping in the extension. The relay receives the
> wallet address being queried and the originating IP. It keeps no logs, sets no cookies, and is a
> closed relay: it accepts only account-history queries for a fixed set of chains and cannot be
> used as a general-purpose API key. Users have two first-class alternatives, both of which bypass
> it entirely — disable incoming history (the extension then makes zero requests), or supply their
> own explorer API key (requests go directly to the explorer). No other user data is transmitted.

🔒 This must match `SECURITY.md` A7 and the qnovaa.com privacy policy. **A7 is canonical** — if
they ever disagree, A7 wins and this section gets re-synced.

### The alternative, if you would rather certify "no collection"

Ship incoming history **default-off**. The proxy then becomes opt-in and the default build phones
home to nobody. It costs a worse first-run experience (a new user sees no incoming transfers until
they find the setting) and reverses ADR-020, so it needs its own ADR. **I recommend against it** —
the disclosure above is accurate, cheap, and honest, and default-off would trade a real usability
win for a paperwork simplification.

---

## 5. Pre-submit claim check

Run this immediately before uploading. It should print **nothing**:

```bash
grep -rniE 'quantum[- ]proof|quantum[- ]safe|unbreakable|military[- ]grade' store-listing.md
grep -rniE 'verified on.chain|on.chain verification' store-listing.md
grep -rniE 'falcon|fips ?206' store-listing.md
```

Then confirm by hand:
- [ ] `https://qnovaa.com/privacy` loads (site deployed) and `privacy@qnovaa.com` is a real mailbox
- [ ] Summary here is byte-identical to `manifest.json`'s `description`
- [ ] Screenshot 3 shows both signatures marked verified, and **no address** anywhere in PQ Lab
- [ ] No screenshot contains a real recovery phrase or a funded mainnet account
- [ ] 1.7.5 red-team hour is done and its SHA recorded — do not submit before this
- [ ] Visibility decided (see [[RELEASE]] "Staged rollout" — **private + trusted-tester group** is
      a control; unlisted is only a convention)
