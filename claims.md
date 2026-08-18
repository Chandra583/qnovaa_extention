---
title: Claims
type: guardrails
status: canonical
updated: 2026-08-18
tags: [qnovaa, claims, copy, compliance]
---

# QNovaa — Claims (claims.md)

> **This file governs CLAIMS, not copy.** A claim is a sentence that asserts something about
> security, capability, provenance, or what a contract is. "Hide zero balances" is copy. "Unverified"
> is a claim, because it tells a user what QNovaa does and does not vouch for.
>
> It is deliberately **not** a catalogue of every user-facing string. A copy deck duplicating what
> already exists in JSX rots within a sprint, and a deck that has drifted is worse than none — it
> reads as authoritative while being wrong.
>
> 🔒 `rules.md` still outranks this file, as it outranks everything.

> ⚠️ **This file reverses an in-code 🔒 note.** `scripts/compliance/pass3-claims.mjs` used to read
> *"There is no claims.md — do not invent one; §3 is the table that governs."* That was true when
> §3's handful of rows was the whole surface. Step 1.11 added copy that makes trust assertions about
> specific contracts, which is more than a decisions table should carry. The note was amended in the
> same commit that created this file, along with `rules.md` §3 — the rule was changed in the open,
> not routed around.

---

## 1. Banned phrases

🔒 **Enforced.** Each `id` below matches a rule in `pass3-claims.mjs`, and pass 3 fails if the two
lists diverge in either direction — a phrase documented here without a rule, or a rule not
documented here. The regexes live in the script because regexes belong in code; the *reasons* live
here because reasons belong in prose.

Every rule carries a repudiation escape: writing *"we never say quantum-proof"* is not a violation.
That is why this file, and the rest of the repo, can name the banned phrases at all.

| id | Never write | Why |
|---|---|---|
| `quantum-proof` | "quantum-proof", "quantum-safe" | Funds are secured by ECDSA. `tx/sign.ts` collapses a signature bundle to `bundle[0]`, so no post-quantum signature protects a single satoshi today. The honest word is **quantum-ready**. |
| `verified-on-chain` | "verified on-chain", "on-chain verification" — of any PQ scheme | ADR-025 dropped the on-chain leg. ADR-026 authorises building it on **testnet**; until a UserOp signed with ML-DSA moves real testnet value, this is false. 🔒 True of ML-DSA and SLH-DSA, anywhere, in any material. |
| `fips206-final` | FIPS 206 described as final, finalized, or a standard | It is a **draft**. FALCON is not a finalized NIST standard and saying so is a factual error, not a stretch. |
| `military-grade` | "military-grade", "bank-grade", "unbreakable", "uncrackable", "100% secure" | Meaningless as engineering and false as a promise. No wallet is 100% secure, and a user who believes otherwise takes risks they would not otherwise take. |
| `fips-validated` | "FIPS-validated", "FIPS-certified" — of liboqs or `@noble` | Neither is FIPS-validated. The production disclaimer stands until a validated implementation exists. |
| `retired-names` | "QWallet", "NovaWallet" | Product is **QNovaa**, token is **QNC**. Retired names must not reappear in code or docs. |
| `placeholder` | `TODO`, `FIXME`, `TBD`, `Lorem ipsum` in user-visible strings | Unfinished text reaching a user is a broken promise about how finished the product is. ⚠️ The bare word "placeholder" is deliberately *not* matched — `placeholder="Passphrase"` is legitimate HTML, and a scanner that cries wolf is one nobody reads. |

---

## 2. Sanctioned claims

The claims QNovaa **does** make. Each is true today and each is narrower than it is tempting to write.

| Claim | Where | Bound |
|---|---|---|
| *"working hybrid PQ signing on testnet"* | the umbrella PQ claim | 🔒 **On testnet.** ML-DSA refuses every chain but 97 at four independent layers. |
| `ML-DSA-44 hybrid signing, verified in-wallet.` | PQ Lab | Pinned as `EXPECTED_CLAIM` in pass 3 and asserted at **BLOCKER** severity — the string is the claim, so drift is a finding. "verified **in-wallet**" is the load-bearing half. |
| *"the same recovery phrase also derives your post-quantum keys"* | onboarding | True: the ML-DSA key is genuinely HKDF-derived from the same master seed. It protects nothing today, and no copy may imply otherwise. |
| 24 words / 256 bits of entropy | onboarding, store listing | True since ADR-029. ⚠️ Existing wallets are 12 words and are not migrated — copy that names a count must be true for **both**, or must name neither. |

🔒 **"ML-DSA verified on-chain" is false — never write it.** Kept here as well as in `SECURITY.md`
because it is the single claim this product is most likely to overstate.

---

## 3. Trust copy (Step 1.11)

These strings tell a user what QNovaa vouches for. They are claims, and changing them changes what
the product asserts.

| String | Asserts |
|---|---|
| `Unverified` (badge) | This contract is **not** on QNovaa's curated list. It is a statement about *our* knowledge, never about the token being fake — a legitimate token is "unverified" here until curated. |
| *"This token isn't on our verified list. Symbol and decimals were read from the contract — QNovaa makes no claim about what it is."* | The explicit disclaimer of any judgement. 🔒 The last clause is the important one and must not be softened into reassurance. |
| `Duplicate symbol` (badge) + *"…is also the symbol of a curated contract on {chain}. These are different contracts. Check the address before you send anything."* | Two contracts share a ticker. States the fact and the action, and stops short of calling the newcomer a scam — it may be a legitimate bridged asset, which Polygon's two USDC contracts prove. |
| *"This contract copies a curated token's symbol… Scam tokens are made exactly this way. Only add it if you know precisely what it is."* | The import-time spoof warning. Here the stronger wording **is** warranted: the user is about to add it, and this is the last moment before it sits beside their real holdings. |
| *"Symbol and decimals were read from this contract, not from your input."* | Provenance. The wallet trusts the chain, never the paste. |

⚠️ **Token artwork asserts nothing.** Identicons are derived from the contract address, so two
contracts claiming the same symbol look different — useful, but not evidence. Bundled artwork is
local convenience. 🔒 No copy anywhere may say or imply that a mark verifies a token.

---

## 4. Where else claims are governed

- `rules.md` §3 — the decisions table; still canonical for decisions, and points here for claims.
- `SECURITY.md` — the threat model and accepted-risk rows; A7 is canonical for the proxy flow.
- `scripts/compliance/pass3-claims.mjs` — the enforcement, over the manifest, `store-listing.md`,
  and every in-app `.tsx`. Anything in the **public** listing escalates to BLOCKER.
