---
title: Home
type: index
status: living
phase: "1.9"
updated: 2026-07-31
tags: [qnovaa, moc, index]
---

# 🏠 QNovaa — Home

**Product = QNovaa · Token = QNC.** A self-custody, multi-chain wallet engineered to survive the
post-quantum transition — *the wallet you won't have to abandon when quantum computers arrive.*

> 🔒 **The docs live inside the git repository**, so they are versioned with the code and travel
> with it. There is exactly one copy of each. Until 2026-07-14 there were two, and the outer set had
> drifted badly — `phases.md` showed **0 tasks done** when 20 were, and `architecture.md` was missing
> **half its ADRs**. That is why there is only one copy now.
>
> ⚠️ **The vault root moved to `qnc/` on 2026-07-31** so this repo and `qnovaa-site/` form one
> connected graph. The *docs* are still versioned here; only `.obsidian/` config now sits outside a
> git repo. See [[memory]] §2.

---

## ▶ Where the build actually is

| | |
|---|---|
| **Current step** | **v0.1.0 is code-ready for the Chrome Web Store.** What remains is founder + deployment work, not code ([[memory]] §1) |
| **Done** | Phase 1 complete: 1.0 scaffold → 1.7 hardening · 1.8 beta distribution · **1.9.5 PQ Lab** |
| **Green** | 358 unit (217 core + 141 ext) · 53 e2e · lint 0 · gate ✓ · `release/qnovaa-0.1.0.zip` |
| **Shipping crypto** | **ECDSA secp256k1 for all funds.** Plus **ML-DSA-44 in PQ Lab** — testnet demonstration, no address, holds nothing (ADR-022) |

### ⚠️ Outstanding — do not lose these
- **1.7.5 red-team hour has never been recorded.** A public listing was chosen while mainnet is
  opt-in reachable, so [[SECURITY]] A9's revisit-gate is being crossed deliberately. One hour
  against the [[SECURITY]] §5b checklist. **Do it before uploading.**
- **`https://qnovaa.com/privacy` is written but NOT deployed** — the store rejects a wallet without
  a reachable policy URL. See [[site-phases]] S3.
- **The history proxy is not deployed.** Incoming history fails closed (honest notice, zero
  requests) until `VITE_HISTORY_PROXY_URL` is set to `https://history.qnovaa.com`.
- **1.3 Touch ID matrix and 1.5.3 real send** still owed against real hardware.

---

## 📚 The docs, and which one wins

Precedence when they disagree: **[[rules]] 🔒 > [[phases]] order > [[prd]] detail.**

| Doc | Answers | Read it when |
|---|---|---|
| [[rules]] | 🔒 NEVER / ALWAYS — the canonical guardrails | **always in force** |
| [[phases]] | WHEN & in what order to build | before writing ANY code |
| [[product]] | WHO we serve, WHY this exists, where it goes | positioning, copy, market context |
| [[prd]] | WHAT & WHY for the MVP | scoping a feature |
| [[architecture]] | HOW it's structured + **16 ADRs** | structural decisions |
| [[SECURITY]] | threat model + crypto-dependency justifications | touching crypto or deps |
| [[memory]] | session-to-session state | **read first, every session** |
| [[qnovaa/CLAUDE|CLAUDE]] | session-loaded guardrails (mirrors [[rules]]) | auto-loaded every session |
| [[RELEASE]] | how to cut, package and upload a build | shipping |
| `.claude/skills/code-review/SKILL.md` | the `code-review` skill | reviewing changes |

> The code-review skill is **not** a wiki-link: it lives under `.claude/`, and Obsidian ignores
> dot-folders. Open it from the file tree, not the graph.

**Maps:** [[Crypto core map]] — a canvas of the crypto core and how the vault fits together.

---

## 🌐 The other half of the vault — qnovaa.com

The marketing site lives beside this repo in `qnovaa-site/`, in the **same vault**, so the links
below resolve both ways. It describes this product but does not build it — which is exactly why its
claims have to be governed from here.

| Site doc | What it is |
|---|---|
| [[site-home]] | Index for the site half |
| [[site-rules]] | 🔒 Canonical claim + design guardrails for the site |
| [[site-architecture]] | Stack, routes, live-data flow, `/api`, SITE-ADRs |
| [[site-phases]] | Site build order — **S3 blocks the store submission** |
| [[site-product]] | Who the site is for and what it may claim today |
| [[site-security]] | The site's own threat surface |
| [[site-memory]] | Site session state |

> 🔒 **[[rules]] §3 and [[product]] §9 outrank everything on that site.** On 2026-07-31 it
> advertised four live NIST algorithms and a deployed on-chain Dilithium verifier — neither exists.
> If the site and these docs ever disagree about what the product does, **these win**.

---

## 🧭 Start here

- **Starting a session?** → [[memory]] §0, then [[phases]] for the first unchecked task.
- **Building something?** → [[phases]] order, obey [[rules]] 🔒. Never pull future work forward.
- **Touching crypto or adding a dependency?** → [[SECURITY]] §3. A new crypto dep without a
  justification block there is a [[rules]] §1 violation.
- **Writing copy?** → [[product]] §8/§9. 🔒 We ship ECDSA: **"quantum-ready", never "quantum-proof."**
  Overclaiming is, in [[product]]'s own words, *a fireable offence for the brand*.
- **Why does it work this way?** → [[architecture]] §12. The ADRs carry the reasoning.

---

## ⚡ The five prime directives (from [[rules]])

1. **Key material never leaves the crypto worker.** Not the main thread, not React state, not the
   background SW, not storage, not logs, not URLs, not test fixtures.
2. **Everything persisted is ciphertext.** AES-256-GCM `VaultEnvelope`, or it isn't stored.
3. **The `Signer` interface is sacred.** All signing returns a `SignatureBundle` — an **array**.
4. **Stateless signing only, forever.** No counters, no OTS indexes. XMSS-class schemes are banned
   in every component, in every phase.
5. **Follow [[phases]] order.** Build the first unchecked task. Only that one.

---

## 🧠 The decisions worth knowing before you touch anything

| ADR | What it protects |
|---|---|
| **009** | WebAuthn PRF crosses to the worker as a **non-extractable `CryptoKey`**, never raw bytes. Honest limit: PRF protects *at-rest*, not against a compromised popup. |
| **010** | The envelope AAD binds the **wrap set** — otherwise an attacker strips your passkey wrap and silently downgrades you to a keyloggable passphrase. |
| **012** | `MNEMONIC` is the **one** response allowed to carry a secret. Single-use, fails closed, never re-opened. 🔒 **Do not add a second.** |
| **013** | **Nothing is persisted until the backup quiz passes** — an un-backed-up wallet cannot exist on disk. |
| **014** | The crypto worker has **no network client**. A compromised vault has nowhere to send the keys. |
| **016** | Onboarding runs in a **full tab** — in the popup, a stray click killed the worker and destroyed the un-persisted wallet. |

---

*Navigation hub for the graph view. It documents nothing new — the source of truth is in the linked
docs, and [[rules]] is canonical.*
