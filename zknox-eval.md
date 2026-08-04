---
title: ZKNOX ETHDILITHIUM evaluation (Track B1)
type: technical
status: complete
updated: 2026-08-04
tags: [qnovaa, crypto, ml-dsa, erc-4337, adr-021, adr-025]
---

# ZKNOX ETHDILITHIUM — on-chain ML-DSA verifier evaluation

**Question:** can post-quantum signatures actually authorise QNovaa transactions, rather than only
signing demo messages? On EVM the only route is an ERC-4337 account whose `validateUserOp` verifies
a PQ signature on-chain — which needs a verifier that is *standards-conformant* and *licensed*.

## Verdict: ✅ **WIRE COMPATIBILITY PROVEN ON-CHAIN**

> **Updated 2026-08-04, later the same day.** The "not proven" gap below has been closed. Foundry
> was installed and the cross-check run for real:
>
> ```
> [PASS] testNobleSignatureVerifiesOnChain()   Gas used: 8,102,658
> [PASS] testTamperedSignatureIsRejected()
> ```
>
> A signature produced by **`@noble/post-quantum` `ml_dsa44`** — the exact library
> `MlDsaSigner` uses — is **accepted by ZKNOX's NIST-standard Solidity verifier**. The tampered-
> signature test is what makes that meaningful: flip one bit and it is rejected, so the pass is not
> a verifier that returns `true` unconditionally. Reproduce with `tools/pq-kat/onchain/` (README +
> generator committed; runs from a clean clone).
>
> Also confirmed independently: their own NIST KAT test passes at **8,125,860 gas**, matching the
> README's 8.1M claim.
>
> 🔒 **This unblocks TESTNET work only.** It is still unaudited, still not on BSC, and the mainnet
> audit gate is untouched. No claim about on-chain PQ may be made until an ADR supersedes ADR-025.

Every gate that killed poqeth (`kat-result.md`) passes here. **This does not mean 1.9.2 is
unblocked** — see *Not proven* and *Blockers* below. It means the route is worth the next step.

> ⚠️ **Correction to ADR-025.** ADR-025 dropped the on-chain PQ leg on 2026-08-03. That verdict was
> reached by evaluating **poqeth only**, and its conclusion was written too broadly — as though no
> viable verifier existed anywhere. That was an over-generalisation from a single sample. This
> evaluation reopens the question on new evidence. ADR-025's *decision* (ship v0.1.0 with no
> on-chain PQ claim) stands and is unaffected.

---

## The evidence

### 1. Licence — ✅ MIT, and it agrees with itself

The exact failure mode of poqeth (docs said MIT, every source file said `UNLICENSED`). Checked both:

- `LICENSE`: `MIT License · Copyright (c) 2025 ZKNoxHQ`
- Every file we would use — `ZKNOX_dilithium.sol`, `ZKNOX_dilithium_core.sol`, `ZKNOX_shake.sol`,
  `ZKNOX_NTT_dilithium.sol` — carries `// SPDX-License-Identifier: MIT`.

### 2. 🔒 There are TWO verifiers, and only one is usable

| Contract | Gas | Status | Use it? |
|---|---|---|---|
| **`ZKNOX_dilithium`** | **8.1M** | ✅ **NIST MLDSA KAT pass** | ✅ **YES — this one** |
| `ZKNOX_ethdilithium` | 4.9M | MLDSAETH KAT pass — *"an alternative version with a cheaper hash function"* | ❌ **NO** |

🔒 **`ETHDilithium` is the poqeth trap wearing a better licence.** A cheaper non-standard hash means
signatures from `@noble` will not verify against it, and adopting it would forfeit the "FIPS 204"
claim entirely. The 3.2M gas saving is not worth it. Any integration must pin the **standard**
contract by address and assert it, or a future redeploy could silently swap the semantics.

### 3. Wire compatibility — ✅ matches `@noble` exactly

`ZKNOX_dilithium.sol` is headed *"Dilithium Signature verifier following NIST specification"*, and:

- `require(signature.length == 2420, "invalid signature length")` → **ML-DSA-44 precisely**, our
  parameter set.
- Parses `cTilde = slice(sig,0,32)`, `z = slice(sig,32,2304)`, `h = slice(sig,2336,84)`.
  **Verified against `@noble` locally: 32 + 2304 + 84 = 2420, byte-for-byte the same layout.**
- Public key 1,312 B = rho 32 ‖ t1 1,280 — matches `@noble`'s `publicKey` length exactly.
- Imports `CtxShake, shakeUpdate, shakeDigest` from `ZKNOX_shake.sol` — **real SHAKE in Solidity**,
  not a keccak substitution. This is the single biggest difference from poqeth, which used
  `keccak256` at all 8 hash sites.
- **The FIPS-204 §5.2 domain separator is identical:**
  ```solidity
  bytes memory mPrime = abi.encodePacked(bytes1(0), bytes1(uint8(ctx.length)), ctx, m);
  ```
  i.e. `M' = 0x00 ‖ len(ctx) ‖ ctx ‖ M`. Confirmed on our side: `@noble` honours `context`, and a
  ctx-signature **fails** to verify without it. Both sides agree on what is being signed.

Reproduce: `node tools/pq-kat/generate-vectors.mjs` (now emits ML-DSA-44 vectors and asserts the
exact slice offsets, so a `@noble` upgrade that changed the encoding fails there rather than as an
opaque on-chain `false`).

### 4. It is already deployed, and the account model is ours

From the Ethereum Foundation's [Kohaku](https://github.com/ethereum/kohaku) deployments, Sepolia:

| Contract | Address |
|---|---|
| `mldsa` verifier (**standard**) | `0x092c5d82069de997E34Ce2505CA7D5042f3721ef` |
| `mldsaeth` verifier (avoid) | `0xA7D6d8A62521F316a77372ebfCAdbb5B44be1C34` |
| `mldsa_k1` account factory | `0xF45104FCfBB9233cEa6D516d71ba57F6961B8C2e` |

🔒 Note `mldsa_k1`: `postQuantum: mldsa`, `preQuantum: ecdsa_k1`. **That is a hybrid ECDSA + ML-DSA
account** — structurally what PQ Lab demonstrates, except as a real account that can hold and spend.
It is the shape ADR-024 says a PQ account must have before the ban can lift.

### 5. Gas — ✅ fits, measured

8.1M for the standard verifier. **BSC testnet block gas limit measured live: 100,195,405** — so a
verification is ~8% of a block. Comfortable. This closes ADR-021's open question (2), recorded as
UNMEASURED since July. (For scale, on BSC *mainnet* 8.1M gas is roughly a few dollars per
transaction — viable but not free, and mainnet is audit-gated anyway.)

---

## ✅ Proven — how, and what it cost to find out

Done in a scratch clone, not the repo. Foundry 1.7.1 installed (binaries verified against the
attestation file); ZKNOX's repo cloned with `InterfaceVerifier` + `sstore2`; their Python reference
installed to expand the public key.

**Three checks, all green:**

| Check | Result |
|---|---|
| Their own NIST KAT test (`dilithiumKATS.t.sol`) | ✅ PASS — 8,125,860 gas |
| **Our `@noble` signature → their Python** (`Dilithium2.verify`, SHAKE params) | ✅ PASS, incl. ctx and a tampered-signature rejection |
| **Our `@noble` signature → their Solidity** (`ZKNOX_dilithium.verify`) | ✅ **PASS — 8,102,658 gas** |

Reproducible from `tools/pq-kat/onchain/` — README plus `build-crosscheck.py`, which asserts the
Python cross-verify before emitting the Foundry test, so a mismatch stops there rather than
surfacing as an unexplained on-chain `false`.

### 🔒 Two things that would have silently broken this

1. **`pk_for_eth()` defaults to `Keccak256PRNG`** — that prepares a key for **ETHDilithium**, the
   non-standard variant. The NIST path needs `_xof=shake256, _xof2=shake128` passed explicitly.
   Using the default produces a key that fails verification with no diagnostic at all. This is the
   same class of trap as poqeth, one function-default away.
2. **`compact_256(32)` returns `t1` as `[4][1][32]`**, while the Solidity side wants `[4][32]`. The
   middle dimension must be flattened.

Both are encoded in the committed script so the next person does not rediscover them.

## Blockers that remain, in order

1. ⚠️ **NOT AUDITED.** The repo says, in bold, *"This is an experimental work, not audited: DO NOT
   USE IN PRODUCTION, LOSS OF FUND WILL OCCUR."* Acceptable for **testnet**. It does **not** move
   the mainnet gate one inch — that still needs the third-party audit ([[prd]] §7, $150K–400K).
2. ⚠️ **Not deployed on BSC.** Sepolia and Arbitrum only. We would deploy the verifier ourselves to
   BSC testnet — cheap, but it makes us the deployer of an unaudited contract, which needs saying
   out loud in any user-facing copy.
3. ⚠️ **The public key must be pre-expanded** — the real integration cost. On-chain the key is
   `PubKey { uint256[][][] aHat; bytes tr; uint256[][] t1; }`: the **NTT-domain Â matrix**, not the
   raw 1,312 bytes. Producing it needs `ExpandA(rho)` + NTT + `tr = SHAKE256(pk, 64)`, none of which
   `@noble` exposes. Either port it to TypeScript (bounded, testable against their Python
   reference) or precompute offline. It is a **one-time `setKey` per account**, not per signature.
4. **Everything in the 4337 send path** — the separate scope already mapped: UserOp builder, 2D
   EntryPoint nonce, bundler RPC, `eth_getUserOperationReceipt`, and the dual-address account model.
   🔒 ADR-024 is explicit that the 4337 path must land **before** the PQ-account ban lifts.

## Recommendation

**B1 is complete and the route is real.** The cryptography question is settled: our signatures
verify on-chain. What remains is ordinary (if substantial) engineering with a known shape — B2's
UserOp path and B3's dual-address account model — plus deploying the verifier to BSC testnet.

🔒 **Before B2 starts it needs its own ADR**, because it reverses ADR-025's scope and lifts the
ADR-024 PQ-account ban, which ADR-024 itself says may only happen *after* the 4337 path lands. The
honest framing for that ADR: this makes PQ **authorise testnet transactions**. It does not make PQ
secure mainnet funds, and the audit gate is unchanged.

🔒 Nothing in this document changes what QNovaa may claim today. Until a PQ signature actually
authorises a transaction on a public chain, the sanctioned claim remains **"ML-DSA-44 hybrid
signing, verified in-wallet"**, and "verified on-chain" stays forbidden (ADR-025).
