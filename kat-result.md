---
title: poqeth FIPS-205 compatibility check
type: technical
status: complete
updated: 2026-08-03
tags: [qnovaa, crypto, slh-dsa, adr-021]
---

# poqeth ⇄ FIPS-205 SLH-DSA compatibility — result

**Question (ADR-021, open item 1; gates [[phases]] 1.9.2):** does the poqeth SPHINCS+ Solidity
verifier accept **final FIPS-205 SLH-DSA-128s** signatures, or only pre-final round-3 SPHINCS+?

## Verdict: ❌ **INCOMPATIBLE** — and for a more fundamental reason than the ADR anticipated

ADR-021 framed the risk as *round-3 vs final FIPS-205*. The real answer is that poqeth's verifier
does not implement **any** standardized SLH-DSA/SPHINCS+ parameter set, and separately **cannot be
used at all for licensing reasons**. Either finding alone kills 1.9.2 as specced.

**1.9.2 cannot be built on poqeth. This is not a "try harder" result.**

---

## Evidence

Everything below was verified on 2026-08-03 against
`https://github.com/ruslan-ilesik/poqeth` @ `main`, and is reproducible.

### Finding 1 — the verifier is Keccak-256-instantiated (TECHNICAL, fatal)

`src/sphincsPlus/sphincsPlus.sol` (533 lines) uses **`keccak256` for every hash call** — 8
occurrences, at lines 196, 310, 314, 345, 387, 395, 399, 410. It contains:

| Hash | Occurrences |
|---|---|
| `keccak256` | **8** |
| `sha256` | **0** |
| `shake` / `sha3_` | **0** |

FIPS-205 defines exactly two families of parameter set: **SHA2** and **SHAKE**. Round-3 SPHINCS+
offered SHAKE256, SHA-256 and Haraka. **Keccak-256 is none of them** — it differs from SHAKE256 in
padding and output function, and the EVM's native `keccak256` is not SHA-3 either.

So this is not "round-3 rather than final". It is a **research re-instantiation of the SPHINCS+
structure over the EVM's cheap native hash**, which makes sense for the paper's purpose
(benchmarking on-chain verification cost) and makes it unusable as a verifier for signatures from
any standards-conformant library.

### Finding 2 — the verifier skips message hashing entirely (TECHNICAL, fatal)

```solidity
function verify(bytes32 M, SphincsSig memory SIG) public returns (bool){
    bytes32 R = SIG.r;
    ...
    //We assume M is already diggest for testing hamming weight propouses
    bytes32 digest = M;
```

`verify` takes a **pre-computed 32-byte digest**, not a message. The randomizer `R` is read from
the signature and then **never used**. That means `H_msg(R, PK.seed, PK.root, M)` — the step where
FIPS-205's domain separator and context string live — **does not exist in this contract**. Even
with a matching hash function, there is no code path that could consume a FIPS-205 signature
correctly.

### Finding 3 — poqeth is **not MIT-licensed**. ADR-021's premise is false (LEGAL, fatal)

ADR-021 says, twice, "the **poqeth SPHINCS+ verifier (MIT)**" and "poqeth … the **MIT** reference
library for on-chain PQ verification". Checked directly:

- GitHub's license API for the repo returns **`license: None`** — there is no `LICENSE` file.
- Every Solidity source file begins `// SPDX-License-Identifier: **UNLICENSED**`
  (verified on `src/sphincsPlus/sphincsPlus.sol` and `src/xmss/xmss.sol`).

No license means **all rights reserved** by default. Vendoring, deploying or deriving from this
code would be a copyright problem regardless of the technical findings. 🔒 This false claim is in
our own architecture document and must be corrected there, not just recorded here.

### What IS confirmed good: `@noble/post-quantum` 0.6.1 is final FIPS-205

Run `node tools/poqeth-kat/generate-vectors.mjs`:

```
lengths  {"publicKey":32,"secretKey":64,"signature":7856,"seed":48,"signRand":16}
verify with the same context : true    (expect true)
verify with no context       : false   (expect false)
VERDICT: context is honoured → final FIPS-205, not round-3 SPHINCS+.
```

- Sizes match FIPS-205 SLH-DSA-128s exactly: signature **7,856 B**, public key **32 B**, secret key
  **64 B**, keygen seed **48 B** (= 3n for n=16: `SK.seed ‖ SK.prf ‖ PK.seed`).
- **The decisive check:** FIPS-205 §10.2 prefixes the message with a domain separator and context
  string, `M' = toByte(0,1) ‖ toByte(|ctx|,1) ‖ ctx ‖ M`. Round-3 SPHINCS+ has **no context
  concept at all**. `@noble` honours `context` and a signature made with one **fails** to verify
  without it — behaviour that only final FIPS-205 produces.

So the wallet side of 1.9.2 was never the problem. The on-chain side is.

---

## What this means for 1.9.2

1.9.2 ("SLH-DSA verified on-chain") as written is **blocked with no in-repo path forward**. The
sanctioned claim set is unchanged and unharmed: 🔒 QNovaa still may not say "verified on-chain" for
any PQ scheme, and ML-DSA-44 remains local-verify-only (PQ Lab, ADR-022), which is what ships.

**Nothing about the shipping product changes.** No product code was written or modified for this
check.

### Re-scope options — for the founder to choose; none started

| # | Option | Cost | Honest assessment |
|---|---|---|---|
| A | **Drop the on-chain claim; ship PQ Lab as the whole PQ story** | zero | PQ Lab already demonstrates real ML-DSA-44 signing verified in-wallet. The store narrative does not need an on-chain leg. **Recommended.** |
| B | **Wait for EIP-8051's ML-DSA precompile** | zero now | Still Draft, no network, no timeline. Cannot be scheduled — watch, don't plan. |
| C | **Write our own FIPS-205 Solidity verifier** | months, audit-gated | Needs SHA-256/SHAKE-256 in Solidity plus the full FORS+hypertree walk. A verifier bug that accepted invalid signatures would make the demo *dishonest* — worse than not shipping it. ADR-021 already rejected this reasoning for ML-DSA; it applies here unchanged. |
| D | **Find another audited on-chain SLH-DSA verifier** | unknown | None known as of this check. If one appears it needs its own compat check + a real license before it earns an ADR. |

🔒 Per the batch's own rule, this document **records and recommends; it does not build**. Option A
is a documentation change, not an engineering project.

---

## ✅ RESOLVED — Option A chosen (founder, 2026-08-03), ratified as **ADR-025**

The on-chain PQ verification leg is **dropped from the MVP**. [[phases]] 1.9.2 and 1.9.3 are closed
as DROPPED, not deferred — the plan is closed rather than left open as debt that quietly reads as
"coming soon". Scheme `0x02` remains a reserved descriptor byte with no implementation and no
scheduled work.

**QNovaa's post-quantum claim is now, in full:**
> 🔒 **"ML-DSA-44 hybrid signing, verified in-wallet."**

Real FIPS-204 signing, derived from the user's own recovery phrase, produced and verified on their
own device, on testnet — demonstrable on screen in PQ Lab. 🔒 Never "verified on-chain" for any PQ
scheme, in any material, permanently for the MVP. Never "quantum-proof".

---

## Reproducing this

```bash
# The wallet half — runs today, no extra toolchain, fully deterministic:
node tools/poqeth-kat/generate-vectors.mjs

# The poqeth half — evidence gathered by direct source inspection, no Foundry needed:
curl -sSL https://raw.githubusercontent.com/ruslan-ilesik/poqeth/main/src/sphincsPlus/sphincsPlus.sol \
  | grep -c keccak256          # -> 8
curl -sSL https://raw.githubusercontent.com/ruslan-ilesik/poqeth/main/src/sphincsPlus/sphincsPlus.sol \
  | grep -c sha256             # -> 0
curl -sSL https://api.github.com/repos/ruslan-ilesik/poqeth/license   # -> license: None
```

### On Foundry

Foundry is **not installed** on the build machine (`forge`, `anvil`, `cast`, `solc` all absent; no
`~/.foundry`, no `~/.svm`, no `.sol` files in this repo, no Hardhat).

**It was not needed.** The plan anticipated scaffolding a `forge test` against the deployed
verifier, but that would only have produced a red test — the incompatibility is visible in the
source and in the license, and no amount of test harness changes either. Installing a second
package manager and a Solidity toolchain to watch a known-false assertion fail would have been
motion, not evidence. **No Foundry scaffold was written**; if a future candidate verifier appears,
the vector generator above already emits everything a `forge test` would need to consume.
