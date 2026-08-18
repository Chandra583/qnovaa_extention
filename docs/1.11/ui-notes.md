# ui-notes — 1.11.4 Home redesign

Handoff from frontend-engineer to security-reviewer. Implements `docs/1.11/spec.md` §3–§7.

## Components added

| File | Notes |
|---|---|
| `wallet/TokenMark.tsx` | The one artwork seam. Bundled PNG (circular) where `token-icons.ts` has an entry, generated identicon (rounded square) otherwise, identicon again if the PNG fails to load. |
| `wallet/TabBar.tsx` | `<nav>` + `aria-current="page"`, **not** `role="tablist"` — these change routes, so tab roles would misdescribe them. Renders on Home, Activity and PQ Lab. |
| `wallet/TokenRow.tsx` | Mark · symbol · name · badges · amount · remove affordance, with in-place remove confirmation. |

`Brand.meta` widened `string → ReactNode` so the network pill uses the existing right-aligned slot.

## New user-facing strings shipped

`Network: {chain}. Opens settings.` · `Copy full address` · `Address copied` · `Write down your
recovery phrase before you send or receive. Without it, nothing on this device can be restored — by
you, or by us.` · `Tokens` · `Wallet sections` · `Available once your recovery phrase is backed up.`
· `Tokens on {chain}` · `Unverified` · `Duplicate symbol` · `{symbol} is also the symbol of a
curated contract on {chain}. These are different contracts. Check the address before you send
anything.` · `Remove {symbol} from your token list` · `Remove {symbol}?` · `Remove` · `{symbol}
removed from your list.` · `None of the curated tokens for {chain} have a balance on this account.`
· `Other networks` · `Show zero balances ({n})` · `Hide zero balances`

Import-flow strings (S-39 to S-63) are **not** shipped — that is 1.11.5.

## Where the spec proved load-bearing

**The address split.** `data-testid="address"` is read as text and asserted equal to the full 42
characters by 7 e2e cases. Visible truncation is `address-short`; the full value stays under
`address` as `.sr-only`, using clip rather than `display:none` because `helpers.ts` calls
`.waitFor()` (defaults to `state:'visible'`). All 55 e2e specs pass unchanged.

**`goto-settings` moved onto the network pill.** All nine e2e uses are `.click()` and none assert
its text, so the change from a `Settings` button to the chain name is invisible to them. The
standalone Settings button is gone from Home.

**`visibleBalances()` is not used on this path** — it would hide the pinned zero-balance rows.
`BalancesPanel` applies its own predicate. `visibleBalances` still exists for other callers.

**`token-usd-{symbol}` → `token-usd-{address}`** — the old form produced duplicate ids for Polygon's
two USDC contracts.

## 1.11.5 — ImportTokenPanel

One implementation, mounted in **both** Home and Send. It previously lived only inside `SendFlow`,
so Home had no way to add a token at all — and two copies of the import rules could have drifted.

**Import is now two steps: look up, then confirm.** The contract is read first and its symbol, name
and **decimals** are shown before anything is added. Decimals decide where the decimal point lands
on every later transfer, so seeing them before committing is the point of the extra tap.
`send.spec.ts` was updated accordingly — `custom-token-add` no longer exists until a contract has
actually been read; `custom-token-lookup` is the first step.

**One message per failure cause**, because a generic "couldn't read that address" throws away a
diagnosis the core already made: bad checksum (caught locally, no round-trip), `not-a-contract`,
`no-decimals`, `bad-decimals`, `unreadable` — and RPC failure as a **fifth, separate** case.
⚠️ Reporting an unreachable chain as "this is not a token" would send the user looking in the wrong
place entirely.

`findSymbolCollision` runs **before** the add is offered. On a hit the preview gains a danger alert
naming both contracts and the confirm becomes `Add anyway` at danger weight.

## Not done here

- **Read-only chain token lists** (OQ-1) — `listChainId` is always the active chain, which is typed
  `56 | 97`. The Other-networks rows are non-interactive, as specified.

## ⚠️ Open, and shipped in the state the founder chose

**OQ-3 stands.** `0x8289…68B0` carries bundled USDT-resembling artwork but is **not** the curated
BSC USDT. If a user imports it, the row renders real-looking artwork beside an `Unverified` badge —
the exact juxtaposition the address-keyed design exists to prevent. The designer's recommendation
was to require curated membership *and* a `token-icons.ts` entry before showing bundled art. The
founder's instruction was that the placeholder stays, so it does. Changing it later is one condition
in `TokenMark`.

## Verified

`pnpm test` 450 (278 core + 172 extension) · typecheck · lint · `pnpm gate` · `pnpm e2e` 55/55 ·
compliance passes 1–5 clean.
