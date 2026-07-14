---
title: Home
type: index
status: living
phase: "1.5"
updated: 2026-07-14
tags: [qnovaa, moc, index]
---

# 🏠 QNovaa — Home

**Product = QNovaa · Token = QNC.** A self-custody, multi-chain wallet engineered to survive the
post-quantum transition — *the wallet you won't have to abandon when quantum computers arrive.*

> 🔒 **This vault IS the repo.** The docs live inside the git repository, so they are versioned with
> the code and travel with it. There is exactly one copy of each. Until 2026-07-14 there were two,
> and the outer set had drifted badly — `phases.md` showed **0 tasks done** when 20 were, and
> `architecture.md` was missing **half its ADRs**. That is why there is only one copy now.

---

## ▶ Where the build actually is

| | |
|---|---|
| **Current step** | **1.5** — Send/receive BNB + BEP-20 on BSC ([[phases]] §1.5) |
| **Done** | 1.0 scaffold · 1.1 vault protocol · 1.2 crypto core · 1.3 passkey auth · 1.4 onboarding · **1.5.1 RPC layer** |
| **Green** | 124 unit · 18 e2e · lint 0 warnings |
| **Shipping crypto** | **ECDSA secp256k1 only. Zero PQ signing.** ([[SECURITY]] §1) |

### ⚠️ Outstanding — do not lose these
- **The 1.3 manual Touch ID matrix has never been run.** Everything is proven against a *virtual*
  authenticator, which cannot prove the real macOS biometric UX. [[phases]] 1.3 DONE requires it.
- **Foundry is not installed** — needed before the send-flow e2e (1.5.3+):
  `curl -L https://foundry.paradigm.xyz | bash && foundryup`
- **[[SECURITY]] §6 has no disclosure contact** — ship-blocking for the closed beta ([[phases]] 1.8).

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
| [[CLAUDE]] | session-loaded guardrails (mirrors [[rules]]) | auto-loaded every session |
| `.claude/skills/code-review/SKILL.md` | the `code-review` skill | reviewing changes |
| [[claude-code-prompt-step-1.0]] | the original scaffold prompt | archive |

> The code-review skill is **not** a wiki-link: it lives under `.claude/`, and Obsidian ignores
> dot-folders. Open it from the file tree, not the graph.

**Maps:** [[Crypto core map]] — a canvas of the crypto core and how the vault fits together.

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
