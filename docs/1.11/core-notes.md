# core-notes — Step 1.11 core track (1.11.1 → 1.11.3)

Handoff from core-engineer to frontend-engineer and security-reviewer.

## What landed

**1.11.1 registry v2** — `TokenInfo` gains `logo?` / `source` / `verifiedAt` / `pinned`.
`pinnedTokens(chainId)` is the always-visible set. BSC: QNC, USDT, USDC. Ethereum: USDT, USDC.
Polygon: USDT0, USDC, USDC.e. Testnet 97 stays empty. BUSD dropped.

**1.11.2 import hardening** — `RpcProvider.getCode`, `isContract`, `TokenImportError`,
`findSymbolCollision`, `removeToken`, and a shared `tx/bounds.ts`.

**1.11.3 batching** — `tx/multicall.ts` (`multicall`, `hasMulticall3`, `MULTICALL3`,
`MULTICALL3_ADDRESS`, `MULTICALL_CHUNK`). `fetchTokenBalances` now batches with a per-token fallback.

## What a caller must know

| Change | Consequence for the UI |
|---|---|
| `fetchToken` throws `TokenImportError` with a typed `reason` | `'not-a-contract'` · `'no-decimals'` · `'bad-decimals'` · `'unreadable'`. Each deserves its own message; a generic "couldn't read that address" wastes the diagnosis. |
| `findSymbolCollision(chainId, token)` returns the impersonated curated token or null | Call it **before** offering to add. A non-null result is the red spoof warning. |
| `removeToken(storage, chainId, address)` | Un-import is now possible; the list needs an affordance for it. |
| Polygon curates two `USDC` contracts | Never label a row by symbol alone — `name` disambiguates (`USD Coin` vs `USD Coin (bridged)`). |
| Polygon USDT's symbol is `USDT0` | Not a typo. It is what the contract returns. |
| USDT is 18 decimals on BSC, 6 on ETH/Polygon | Always format with the token's own `decimals`. |

## Two bugs found while building this, both pre-existing

**`refreshBalances` persisted balances it never read.** A chain that failed with no prior cache
entry was written as `wei: '0'`. That records a zero as fact — a later read cannot tell a real zero
from an unreachable chain, and a slow failing refresh could clobber a real balance stored after it
began. Now only entries with `fetchedAt !== null` are written back.

**`BalancesPanel.load()` had no staleness guard.** It re-runs on every `activeChainId` change while
the previous run is still in flight, so on a slow network the old chain's response could land after
the new one and overwrite it — switch to mainnet, see your balance, watch it revert. Every `set*` is
now gated on the run still being current.

Neither was introduced by 1.11. RPC backoff widened the window enough for an e2e spec to catch them.

## Verified

`pnpm test` 443 (278 core + 165 extension) · typecheck · lint · `pnpm gate` · `pnpm e2e` 55/55 ·
`pnpm tokens:verify` 8/8 against live chains · compliance passes 1–5 clean, egress unchanged at the
15-host baseline.

## Still owed

`P6-REDTEAM` — a founder red-team hour bound to the current dist digest, before any upload.
