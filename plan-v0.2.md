---
title: v0.2 — mainnet default · PQ readiness · seed entropy
type: plan
status: approved
updated: 2026-08-17
tags: [qnovaa, v0.2, mainnet, pq, entropy]
---

# v0.2 plan — mainnet default, PQ readiness, seed entropy

> **Status: AWAITING FOUNDER APPROVAL.** Nothing in Part B is built until this is approved.
> ADRs 027–029 are appended to [[architecture]] §12.

## Why now

v0.1.2 is live and real people can install it. Three things that were acceptable in a pre-release
build are no longer: new users land on a **test network** and see play money; the PQ screen is
framed as a **demonstration** rather than as something already true of their wallet; and every new
seed is **128-bit**, which permanently caps the entropy of every post-quantum key that seed will
ever derive.

🔒 **The seed one is the only irreversible item in this batch.** Chain default and screen copy can
be changed in any future version. A user who creates a 128-bit seed today has a 128-bit ceiling
forever — `keyring.ts:156` derives every future scheme from that same master via HKDF, and HKDF
cannot manufacture entropy that was never there. Every day we ship the current default, more users
walk through a one-way door.

## Prechecks (run 2026-08-17)

| | Result |
|---|---|
| A — 1.7.5 red-team hour | ✅ `phases.md:368` ticked; `SECURITY.md:446` records digest `43fef078…` for the shipped v0.1.2 |
| B — mnemonic default | **12 words.** `keyring.ts:70` `generate(strengthBits: 128 \| 256 = 128)` — 256 already supported |
| C — testnet default | `apps/extension/src/config/chains.ts:33` `DEFAULT_CHAIN_ID: 56 \| 97 = 97` |
| D — scheme-0x01 derivation | ✅ exists. `keyring.ts:170` `signerForScheme()` → `keyring.ts:156` `hkdf(master, accountLabel(scheme, index), 32)` |

⚠️ **A is satisfied for v0.1.2 only.** Compliance Pass 6 binds a red-team record to a *content
digest*; v0.2.0 will have a different digest and therefore owes a **fresh hour** before upload.
Budget for it — it is a founder hour, not a script.

## Two corrections to the brief

**1. `claims.md` does not exist.** The brief instructs "all copy through claims.md" and to add
entries to its §1/§2. The claims authority today is `rules.md` §3, mirrored in `CLAUDE.md` §3, with
`SECURITY.md` A7 canonical for the proxy flow. This batch adds ~20 user-facing strings and three
newly-banned phrases, so a real registry is now worth having — see founder decision 3.

**2. Testnet is not being kept for 1.9.2.** ADR-A's stated rationale is that testnet code is needed
for the "1.9.2 on-chain SLH-DSA demo". **1.9.2 was dropped, not deferred** — `phases.md:492`,
ADR-025, closed 2026-08-03. The honest reasons to keep it: e2e coverage, QA, and giving users a
free place to practise sending before they risk real money. Same decision, true rationale.

## ADR-027 — Mainnet default (amends a 🔒 rule)

New installs default to **BSC mainnet (56)**. Testnet moves behind Settings › Advanced ›
"Show test networks", default OFF. Testnet code is **not** deleted. Existing users keep whatever
they have selected — nobody is silently moved onto a network that spends real money.

🔒 **This deliberately reverses `rules.md:72` / `CLAUDE.md:109`** — *"Mainnet by default. Testnet is
default; mainnet is an explicit user opt-in."* Founder-approved 2026-08-17. Both files must be
amended **in the same commit** as the code (they are in documented lockstep), and
`scripts/compliance/pass4-behaviour.mjs:102` (`P4-TESTNET`, currently a **BLOCKER** asserting
`DEFAULT_CHAIN_ID === 97`) must be rewritten to assert the new intent rather than deleted.

**Why the rule existed and why it no longer holds:** it was written when the wallet had no users
and a mis-send was pure downside. Now the opposite failure dominates — a real user funds what they
believe is their wallet, sees `0.0`, and cannot tell that they are on a network whose coins are
worthless. Defaulting to the network people actually came for, with practice mode a deliberate
choice, is the safer product. **The rule is not weakened, it is replaced**: mainnet is still never
*entered* silently — a first-run explainer names the active network before the receive address is
ever shown.

**Consequences:** worker allowlist unchanged `{56, 97}`; core still refuses PQ schemes on 56; the
e2e suite must be able to force testnet, so the toggle needs a programmatic path.

## ADR-028 — PQ Lab becomes PQ Readiness

Supersedes ADR-022's demo framing. Three sections:

1. **Status + fingerprint.** Derive the ML-DSA-44 keypair in the worker via the existing
   scheme-0x01 HKDF path and show `PQ-FP: xxxx xxxx xxxx xxxx` — first 8 bytes of SHA-256(pubkey).
   🔒 Deliberately un-address-like: no `0x`, not 40 hex, **no copy button**, and labelled "a key
   fingerprint, not an address. It cannot receive funds."
2. **Prove it works.** The existing local ML-DSA-44 sign + verify, with sizes (ECDSA 64 B vs
   ML-DSA-44 2,420 B).
3. **Address hygiene.** Exposed/unexposed counts, linking to Receive → fresh address.

🔒 **No PQ account, no PQ address, no receive path.** ADR-024's ban stands; `tx/sign.ts:34` still
collapses the bundle to `bundle[0]`, so a PQ-scheme account would silently sign with the wrong key.
Nothing here creates an account entry.

**Why this is honest and the demo framing was not:** the PQ key genuinely *is* already derived from
the user's seed — that is a true statement about their wallet, not a simulation. What is not true
is that it protects anything today, and section 1's copy says so in the same breath.

## ADR-029 — 24-word seeds by default

New wallets: **256-bit entropy, 24 words**. Import accepts 12 and 24, checksum-validated. Never
below 12. Entropy only from `crypto.getRandomValues`.

**Why:** the master seed is the entropy ceiling for every HKDF-derived key the wallet will ever
produce, and it is fixed at creation — a one-way door. 128-bit is NIST Level 1 and remains
quantum-acceptable; 256-bit is Level 5, and the cost is zero cryptographically. The cost is human:
twelve more words to write down.

**Consequences:** existing 12-word wallets are not migrated and the `VaultEnvelope` format does not
change — both must be *proved by test*, not asserted. Backup UI and the 3-word quiz re-lay out for
24. A 24-word KAT vector is added (standard-style test mnemonic, never realistic).

## Founder decisions needed before Part B

1. **"12 words (compatibility)" advanced option** — expose it, or 24-only for new wallets?
   *Recommend: expose it* behind Settings › Advanced, honestly labelled. Some users restore into
   hardware wallets with 12-word-only firmware, and a wallet that cannot round-trip is worse than
   one with a documented weaker option.
2. **One-tap "move remaining balance to a fresh address"** after a send leaves funds in an exposed
   address. *Recommend: defer to v0.3.* It is a fund-moving flow — it needs its own simulation,
   gas-estimation and BEP-20 handling, and this batch is already large. The exposure *indicator*
   ships now; the remediation button gets its own review.
3. **Create `claims.md`** as the single approved/banned-phrase registry that compliance Pass 3
   reads, or keep the authority in `rules.md` §3? *Recommend: create it.* Pass 3 currently hardcodes
   its rule list in the script; a data file both the script and a human read is better.
4. **Confirm you will run a fresh red-team hour on v0.2.0** before upload. Pass 6 will block
   otherwise, and correctly.

## Part B — build order (appended to phases.md as Step 1.10)

| Task | Ships |
|---|---|
| 1.10.1 | Mainnet default + Settings › Advanced testnet toggle + rules/CLAUDE/Pass-4 amendment |
| 1.10.2 | Fresh addresses + exposure indicator |
| 1.10.3 | PQ Readiness screen |
| 1.10.4 | 24-word default |
| 1.10.5 | Docs, claims, compliance, v0.2.0 release prep |

One atomic commit each, task ID in the message, green before commit.

⚠️ **Exposure detection (1.10.2) is the subtle one.** An address is exposed iff `nonce > 0` on **any**
configured chain — the same key controls the same address on BSC, Ethereum and Polygon, so one send
anywhere reveals the public key everywhere — **or** the local activity ledger shows it has signed
(covers unconfirmed sends). Getting this wrong in the safe direction is fine; getting it wrong in
the unsafe direction tells a user their public key is hidden when it is published forever.

## Forbidden in this batch

PQ accounts · PQ receive addresses · any "PQ address" label · ERC-4337 · on-chain ML-DSA · liboqs ·
SLH-DSA work · deleting testnet code · changing the worker allowlist · moving funds without an
explicit tap.
