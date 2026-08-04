# On-chain cross-check — QNovaa signature ⇄ ZKNOX verifier

Proves that a signature produced by **`@noble/post-quantum` `ml_dsa44`** — the exact library the
wallet's `MlDsaSigner` uses — is accepted by **ZKNOX's NIST-standard Solidity ML-DSA verifier**.

**Result, 2026-08-04: ✅ PASS.** `8,128,703 gas`. See `../../zknox-eval.md`.

🔒 This is the check that must pass *before* any integration work. The poqeth route (`kat-result.md`)
was written into an ADR on the assumption it would work, and only later turned out to be
incompatible. Wire-compat first, always.

## Reproduce

```bash
# 1. Foundry
curl -L https://foundry.paradigm.xyz | bash && foundryup

# 2. ZKNOX's repo + its Solidity deps
git clone https://github.com/ZKNoxHQ/ETHDILITHIUM && cd ETHDILITHIUM
forge install ZKNOXHQ/InterfaceVerifier && forge install 0xsequence/sstore2

# 3. Their Python reference (needed to expand the public key)
cd pythonref && python3 -m venv myenv && ./myenv/bin/pip install -r requirements.txt

# 4. Our vectors, from this repo
node <qnovaa>/tools/pq-kat/generate-vectors.mjs --json /tmp/noble-vectors.json

# 5. Build and run the test
./myenv/bin/python <qnovaa>/tools/pq-kat/onchain/build-crosscheck.py \
    /tmp/noble-vectors.json ../test/QNovaaCrossCheck.t.sol
cd .. && forge test --match-path test/QNovaaCrossCheck.t.sol -vv
```

Sanity check on their side first: `forge test --match-path test/dilithiumKATS.t.sol -vv` should pass
at ~8.1M gas against a NIST KAT vector.

## 🔒 Three traps

1. **Two verifiers exist.** `ZKNOX_dilithium` is NIST-standard (8.1M gas). `ZKNOX_ethdilithium`
   (4.9M) uses *a cheaper non-standard hash* — our signatures will **not** verify against it, and
   using it would forfeit the FIPS-204 claim. Pin the standard one by address.
2. **`pk_for_eth()` defaults to `Keccak256PRNG`** — i.e. it prepares a key for ETHDilithium. The
   NIST path needs `_xof=shake256, _xof2=shake128` explicitly. Get this wrong and verification
   returns a bare `false` with no diagnostic.
3. **The public key must be expanded**: 1,312 raw bytes → **22,400 bytes** on-chain (the NTT-domain
   Â matrix, `tr`, and `t1`). That is a one-time `SSTORE2` write per account — and it is
   uncomfortably close to the **24,576-byte contract size limit**, so it needs re-measuring for any
   other parameter set.

## Not covered here

- **Deployment to BSC testnet.** ZKNOX's contracts are deployed on Sepolia/Arbitrum for Kohaku, not
  BSC. We would deploy the verifier ourselves.
- **The ERC-4337 path** — UserOp builder, bundler, 2D EntryPoint nonce, dual-address account model.
- 🔒 **The audit.** ZKNOX states plainly: *"not audited: DO NOT USE IN PRODUCTION, LOSS OF FUND WILL
  OCCUR."* This unblocks **testnet** work only. Mainnet remains behind the third-party audit
  ([[prd]] §7), and no claim about on-chain PQ may be made until an ADR supersedes ADR-025.
