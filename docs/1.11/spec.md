---
title: Step 1.11 — Home redesign UI specification
type: spec
status: draft — awaiting founder + security-reviewer sign-off
role: ux-designer
updated: 2026-08-18
---

# spec — Step 1.11 Home redesign

Written by `ux-designer`. Implemented by `frontend-engineer` (`apps/extension` only).
Checked by `security-reviewer`.

🔒 **`rules.md` outranks this document.** If a line here requires breaking a 🔒 rule, the rule
wins and the implementer must stop and escalate rather than reconcile it locally.

---

## 0. What this changes and why

v0.1.2 Home renders tokens as bare text, prints a full 42-character address across three lines,
mixes chains into one undifferentiated list, and hides "add token" three taps deep inside Send.
This spec replaces that surface with a token list a MetaMask or Phantom user recognises on sight,
without importing either product's privacy posture: **no remote image, no price call, no indexer,
no account switcher, no one-tap network change.**

### Decisions already made — implemented, not revisited

| # | Decision |
|---|---|
| D1 | Artwork is locally generated. Bundled PNG where `settings/token-icons.ts` has an entry (see OQ-3), deterministic address-derived identicon otherwise. Never a remote image. |
| D2 | The network pill **names** the chain. Tapping it opens Settings. No picker on Home (ADR-027; `network.spec.ts:207`). |
| D3 | Tabs switch **routes**. Activity and PQ Lab stay whole screens and keep `goto-activity` / `goto-pqlab`. |
| D4 | The third tab reads **"PQ Lab"**, not "PQ Readiness". The ADR-028 rename waits for the capability. |
| D5 | No account switcher. `Account 1` stays a hardcoded string. |
| D6 | `+ Import token` is hidden when the listed chain is 1 or 137. The read-only banner gains a curated-set line. |
| D7 | Hide-zero defaults **on**, and applies to non-pinned curated tokens only. Pinned and user-added are always visible. |
| D8 | Fiat stays off by default. No new price UI. |

### Constraints this spec is written inside

- The popup is a **fixed 380×540px** surface. Chrome renders the passkey dialog inside it. Nothing
  here makes the popup taller. §2 carries the pixel budget; exactly one element is allowed to
  absorb overflow, and it is the token list.
- Reuse `popup/ui.tsx`. Three genuinely new components are justified in §3; everything else
  composes `Screen`, `Button`, `Field`, `Badge`, `Card`, `Alert`, `Notice`.
- 🔒 `--brand` is mark ink only. `--accent` is the interactive tint. Not merged, not aliased.
- 🔒 No banned claim phrase (`rules.md` §3, scanned by `pass3-claims.mjs`). §8 is the copy block
  for review; nothing user-facing ships that is not in it.
- 🔒 **No new `chrome.storage` key.** `e2e/webauthn.spec.ts` asserts the exact set of keys present
  after onboarding. This is why the hide-zero preference and the active tab are session state
  (§6.4, §5.3) rather than persisted.

---

## 1. Screen map

```
┌─ popup 380 × 540 ─────────────────────────────┐
│  ◈ QNovaa                  [ BNB Smart Chain ]│  header — mark, wordmark, network pill
│                                               │
│  Account 1                                    │
│  0xAb12…4c9F  ⧉                               │  middle-truncated mono + copy
│                                               │
│              1.5382  BNB                      │  balance hero (active chain native)
│              BNB Smart Chain                  │
│                                               │
│  [    Send    ] [    Receive    ]             │
│                                               │
│  ┌ Tokens ┬ Activity ┬ PQ Lab ┐               │  tab bar — routes, not panels
│  ├────────┴──────────┴────────┤               │
│  │ ◐ QNC        QNovaa          1,204.55      │  ← scrolls, and only this scrolls
│  │ ◐ USDT       Tether USD        382.10      │
│  │ ▨ SHIB  Unverified  Shiba…       0.00      │
│  │ ── Other networks ──                       │
│  │ Ethereum       Read-only     2.0 ETH       │
│  │ Polygon        Read-only          —        │
│  └────────────────────────────────────────────┤
│  Show zero balances (2)                       │
│  [ + Import token ]                           │
│  ───────────────────────────────────────────  │
│  ● Unlocked  ● Backed up      Lock    Wipe    │
└───────────────────────────────────────────────┘
```

Home is one route (`wallet`). Activity and PQ Lab are their own routes and keep their own `Back`
buttons; the tab bar renders on all three so it never disappears under the user (§5.2).

---

## 2. Pixel budget

`.screen` padding is `16px 18px 18px`. Usable inner height = **506px**.

| Band | Height | Notes |
|---|---:|---|
| Brand header | 26 | `.brand` margin-bottom drops 20 → 12 |
| gap | 12 | |
| Account row | 30 | name 12px + address 14px, one line each |
| gap | 8 | |
| Balance hero | 56 | `.balance-hero` padding drops `14 0 6` → `6 0 4` |
| gap | 12 | |
| Send / Receive row | 40 | `.btn` padding drops `11px` → `10px` |
| gap | 12 | |
| Tab bar | 34 | |
| gap | 8 | |
| **Token panel** | **flex, ≥ 120** | `flex:1; min-height:0; overflow-y:auto` |
| gap | 8 | |
| Zero-balance toggle | 24 | `.linkbtn` row |
| gap | 6 | |
| `+ Import token` | 34 | |
| Footer rule + padding | 12 | `.screen__foot` padding-top 14 → 12 |
| Footer row | 26 | badges left, Lock + Wipe right |

Fixed bands total **348px**, leaving the token panel **158px** — about three and a half 44px rows,
with the fourth clipped so the list visibly continues. That clipping is intentional: a list that
ends flush at the fold reads as complete.

🔒 **The token panel is the only element permitted to shrink or scroll.** If a future addition
does not fit, something is removed from the fixed bands — the popup does not grow and the page
body never scrolls.

---

## 3. New components — three, each justified

| Component | File | Why it cannot be a composition |
|---|---|---|
| `TabBar` | `popup/wallet/TabBar.tsx` | Three call sites (Home, Activity, PQ Lab) must render byte-identical navigation with a single source of truth for which entry is current. Duplicating it is how the three drift. |
| `TokenRow` | `popup/wallet/TokenRow.tsx` | A row carries five conditional sub-states (artwork, unverified badge, duplicate-symbol badge, remove affordance, remove confirmation) that would otherwise inline ~60 lines into `BalancesPanel` per row. |
| `TokenMark` | `popup/wallet/TokenMark.tsx` | 🔒 This is the **only** place artwork is chosen. Keeping address-keyed selection in one file is the same argument that made `token-icons.ts` a single seam; scattering it is how a symbol-keyed lookup eventually gets added. |

**Not new components** — compositions that live in files but add nothing to the design system:

- `ImportTokenPanel` (`popup/wallet/ImportTokenPanel.tsx`) — a screen fragment built from `Field`,
  `Button`, `Card`, `Alert`, `Notice`. It gets its own file for size, not for reuse.
- `Account row`, `network pill`, `zero toggle` — `Badge`, `.linkbtn`, and plain markup.

### One extension to an existing primitive

`Brand`'s `meta` prop widens from `string | undefined` to `ReactNode | undefined`, so the network
pill can be passed into the existing right-aligned `.brand__meta` slot. `Screen` forwards it
unchanged. No new prop, no new element, no layout change for the callers that pass a string
(`App.tsx` welcome passes `v${version}`).

### CSS additions

`.tabs`, `.tab`, `.tab--on`, `.acct`, `.acct__addr`, `.token`, `.token__mark`, `.token__id`,
`.token__amt`, `.ident`, `.ident__bg`, `.ident__on`, `.netgroup`, `.sr-only`. All values come from
existing tokens. No new colour is introduced. Both palettes get the same role assignment, so each
rule is written once.

---

## 4. Header, account, hero, actions

### 4.1 Header

`◈ QNovaa` on the left (`Mark size={22}` at `--brand`, unchanged), the network pill hard right.

The pill is a `Badge` rendered as a `<button>`:

- **Text**: `chainConfig(activeChainId).name` verbatim — `BNB Smart Chain` or
  `BNB Smart Chain Testnet`.
- **Tone**: `neutral` on 56, **`warn` on 97**. Testnet must be visually distinct at a glance. The
  whole ADR-027 failure was that a user could not tell which network they were standing on, and a
  balance of `0.0` looks identical on both.
- **Action**: navigates to Settings. It does not change the network, does not open a menu, and
  writes nothing.
- **Testid**: `data-testid="goto-settings"`. 🔒 Nine e2e specs click `goto-settings` on the wallet
  screen; the pill inherits the id rather than a `Settings` button existing elsewhere. All nine
  uses are `.click()` — none assert its text — so the text change from `Settings` to the chain name
  is safe. Verify before landing.
- **Accessible name**: `Network: {name}. Opens settings.` — the visible chain name alone does not
  tell a screen-reader user that this is a link to Settings.
- 🔒 It must **not** render `data-testid="network-active"`, `network-mainnet`, or
  `network-confirm`. `network.spec.ts:207` asserts all three are absent from the wallet screen and
  that assertion is the ADR-027 guarantee in executable form.

### 4.2 Account row

```
Account 1
0xAb12…4c9F  ⧉
```

- `Account 1` — `.label`, hardcoded (D5).
- The address is **middle-truncated**: first 6 characters including `0x`, then `…`, then the last
  4. Checksummed (EIP-55) casing, `.mono`, 13px. Rendering rule: `addr.slice(0,6) + '…' +
  addr.slice(-4)`.
- ⧉ is a copy button, 32×32 hit area, `.linkbtn` colouring.

🔒 **THE TRUNCATION HAS AN E2E CONTRACT.** `data-testid="address"` on this screen is read as text
by `e2e/helpers.ts:93,130` and asserted to equal the full 42-character address by four
`webauthn.spec.ts` cases and three `onboarding.spec.ts` cases. Therefore:

- the **truncated, visible** element carries `data-testid="address-short"`;
- the **full** address stays in the DOM as a `.sr-only` span carrying `data-testid="address"`.

`.sr-only` must use the clip technique — `position:absolute; width:1px; height:1px; overflow:hidden;
clip-path:inset(50%); white-space:nowrap` — and must **not** use `display:none` or
`visibility:hidden`. Two independent reasons: a screen-reader user needs the whole address, and
`helpers.ts` calls `.waitFor()`, which defaults to `state: 'visible'` and would time out on a
display-none node. A 1×1 clipped element has a non-empty bounding box and passes.

This gives screen readers the better outcome anyway: reading `0xAb12 ellipsis 4c9F` aloud is
useless, and the full string is what a user comparing an address needs.

Copy behaviour: `navigator.clipboard.writeText(address)` with the **full** address, label swaps to
`Copied ✓` for 1500ms, and `Address copied` is announced through a polite live region. 🔒 An
address is public — this is the exact opposite of the mnemonic, whose clipboard ban stands.

### 4.3 Balance hero

Unchanged data, tightened box. Native balance of the **active** chain.

- `data-testid="active-balance"` keeps **only the number** as its text. `balances.spec.ts:51`
  asserts `toHaveText('1.5')`; a symbol inside that element breaks it.
- Symbol in a sibling span, chain name on the sub-line.
- Fiat sub-line (`active-usd`) renders only when fiat is on. Unchanged (D8).
- No cached entry → `—`, never `0.0`. See §6.5.

### 4.4 Send / Receive

Two `Button`s in a `.row`, equal width. `goto-send` primary, `goto-receive` secondary. Testids and
gating unchanged. Both act on the **active** chain, always.

---

## 5. The tab bar

### 5.1 Anatomy

Three equal-width buttons in a bordered strip, 34px tall, `--surface-2` ground with the current
entry lifted to `--surface` and its label at `--text` with a 2px `--accent` underline. Non-current
labels at `--text-dim`.

| Label | Testid | Route |
|---|---|---|
| `Tokens` | `goto-tokens` | `wallet` |
| `Activity` | `goto-activity` | `activity` |
| `PQ Lab` | `goto-pqlab` | `pqlab` |

🔒 `goto-activity` and `goto-pqlab` are asserted by 17 e2e specs and must not be renamed, removed,
or made conditional on the tab bar's own state. `goto-tokens` is new.

### 5.2 It renders on three screens

Home, Activity, and PQ Lab all render the bar, with the corresponding entry current. A tab bar that
vanishes when you use it is worse than no tab bar — it turns navigation into a one-way trip and
leaves `Back` as the only exit.

The existing `activity-back` and `pqlab-back` buttons stay exactly as they are (asserted by e2e).
Two ways home is acceptable; removing an asserted one is not.

### 5.3 Not ARIA tabs

The bar is `<nav aria-label="Wallet sections">` containing `<button>`s, and the current one carries
`aria-current="page"`. It is **not** `role="tablist"`. ARIA tabs promise a `tabpanel` in the same
document that swaps without navigation; these change routes and unmount the screen. Using the tab
roles here would tell assistive technology something false about what pressing the control does.

No tab state is stored. The route is the state.

### 5.4 Backup-not-verified

With the persist-after-quiz flow (1.4.2.3) this state is unreachable in practice, and it stays
specified because the gate is the contract (FR-1.2).

- `Activity` and `PQ Lab` render `disabled` with `aria-disabled="true"` and the accessible
  description `Available once your recovery phrase is backed up.`
- The Send/Receive row is replaced by `Alert tone="danger"` carrying string **S-12**.
- The `Tokens` tab still works. Reading a balance risks nothing.
- The footer `receive-state` badge continues to read `Backup required`.

---

## 6. The Tokens panel

### 6.1 Which chain the list is for

The panel is scoped to a **listed chain**, `listChainId`.

In 1.11 `listChainId === activeChainId` and is therefore always 56 or 97 — `ActiveChainId` is typed
`56 | 97` and nothing on Home changes it. The read-only variants below (chains 1 and 137) are fully
specified because D6 and D7 require them and because the registry curates pinned sets for both, but
**they are not reachable in 1.11 unless OQ-1 is resolved in favour of drill-in.** Implement the
variant behind the same `listChainId` parameter so it is correct the moment a route exists; do not
invent the route.

### 6.2 Which tokens the list contains

Source: `tokensFor(storage, listChainId)` → `fetchTokenBalances(...)`.

🔒 **Do not use `visibleBalances()` here.** It filters `userAdded || raw > 0n`, which drops a pinned
curated token at zero balance — exactly the row D7 says must always be visible. Home applies its
own predicate:

```
show(t) = t.userAdded            // the user pasted this contract deliberately
        || t.token.pinned === true   // registry v2 pinned set
        || BigInt(t.raw) > 0n
        || showZero                  // the toggle, §6.4
```

`visibleBalances` stays as it is for any other caller; note for the implementer that knip may then
report it unused on this path (OQ-6).

**Order is deterministic and does not depend on value.** A list that reorders itself as prices or
balances move is disorienting and makes a row's position untrustworthy.

1. Pinned curated tokens, in `CURATED_TOKENS[chainId]` order.
2. Non-pinned curated tokens that pass the predicate, in registry order.
3. User-added tokens, in stored order (oldest first).

### 6.3 Row anatomy — 44px

```
┌──────────────────────────────────────────────────┐
│ ▨28  USDC                            1,204.5500  │
│      USD Coin (bridged)  Unverified   ≈ $1,204.55│
└──────────────────────────────────────────────────┘
```

| Slot | Content | Type |
|---|---|---|
| Mark | 28×28 `TokenMark` | §7 |
| Line 1 left | `token.symbol` | 13px / 600 / `--text` |
| Line 1 right | formatted amount | 13px / `.mono` / tabular-nums |
| Line 2 left | `token.name`, then badges | 11px / `--text-faint` |
| Line 2 right | fiat, only when fiat is on | 11px / `--text-faint` |

🔒 **`name` is mandatory on line 2, not optional.** Polygon curates two contracts that both report
`USDC` — native and bridged. A row labelled by symbol alone is ambiguous on a chain where ambiguity
is the attack. `name` is what separates `USD Coin` from `USD Coin (bridged)`.

🔒 `symbol` and `name` are **untrusted** — a deployer picks them. React escapes them on render; they
are never used as a lookup key for artwork, price, or anything else. Every lookup keys on the
contract address.

**Amount formatting.** `formatAmount(BigInt(raw), token.decimals)` — the token's own decimals,
never `NATIVE_DECIMALS`, never a shared constant. USDT is 18 decimals on BSC and 6 on
Ethereum/Polygon; assuming 18 for a 6-decimal token overstates a balance a trillionfold. Display
truncates to 4 fraction digits and **never rounds up** — showing more than a user has is a lie the
UI must not tell. The exact value goes in `title` and in an `.sr-only` span so it is recoverable.

**Badges** (line 2, after `name`):

| Condition | Badge | Tone |
|---|---|---|
| `userAdded === true` | `Unverified` | `warn` |
| `findSymbolCollision(listChainId, token) !== null` | `Duplicate symbol` | `danger` |

A row can carry both. When `Duplicate symbol` is present, the row expands to 60px and the detail
line **S-20** renders beneath in `--danger-text`. This is the persisted-token echo of the import-
time warning; a spoof token already sitting in the list must keep saying so, not only at the moment
it was added.

**Testids**: `data-testid={`token-${address.toLowerCase()}`}` per row (already the convention in
`BalancesPanel`), and the list keeps `data-testid="token-list"`.

⚠️ The existing fiat testid `token-usd-{symbol}` is keyed on **symbol** and produces two identical
ids for Polygon's two USDC contracts. Change it to `token-usd-{address.toLowerCase()}`. No e2e spec
asserts the current form.

**Un-import.** `removeToken(storage, listChainId, address)` exists and the list needs an affordance.
Rows with `userAdded === true` — and only those — carry a trailing `✕` button, 32×32 hit area,
`--text-faint`, `--danger` on hover/focus. Tapping it does not remove anything: the row's content is
replaced in place by

```
Remove USDC?     [ Remove ]  [ Cancel ]
```

`Remove` is `variant="danger" auto`, `Cancel` is `variant="ghost" auto`. On success the row
disappears and **S-26** is announced politely. There is no modal — a modal inside 380×540 costs
more than it buys.

Curated tokens have no remove affordance. They are not something the user added.

### 6.4 Networks group

The read-only chain rows stay, moved to the bottom of the scrolling panel under a `Other networks`
group label. This is the fix for "every chain stacked into one list": the active chain's **assets**
come first, the other chains' **native balances** are a labelled group beneath.

🔒 Structure and text are preserved exactly, because e2e asserts them:
`data-testid="balance-1"`, `balance-56`, `balance-97`, `balance-137`, each containing the chain
name, the `Read-only` badge, and the amount (`balances.spec.ts:52-57`, `network.spec.ts:142,194`).

In 1.11 these rows are **not interactive** (see OQ-1).

### 6.5 Zero-balance toggle

A single `.linkbtn` row directly beneath the panel, left-aligned.

- Default **on** — zeros hidden (D7).
- Scope: non-pinned curated tokens only. Pinned and user-added are never hidden by it.
- Off: **S-37** `Show zero balances (n)` where `n` is the number currently hidden. Renders only
  when `n > 0`; there is nothing to offer otherwise.
- On: **S-38** `Hide zero balances`.
- 🔒 Session state, not persisted. A new `chrome.storage` key would break
  `e2e/webauthn.spec.ts`'s exact-key-set assertion, and a preference this cheap to re-set is not
  worth a storage contract.
- `aria-pressed` reflects the state.

---

## 7. Artwork

### 7.1 Selection rule

```
1. tokenIconFor(address) !== null  → bundled PNG, <img width=28 height=28>, circular
2. otherwise                       → generated identicon, inline SVG, rounded square
3. bundled PNG fails to load       → fall back to the identicon. Never a broken image.
```

🔒 Address-keyed, lowercased, always. Never symbol-keyed. `symbol()` is attacker-controlled free
text; keying artwork on it hands every fake "USDT" the real token's mark the instant it is pasted.

🔒 No remote URL, ever — not for artwork, not for a fallback, not "just for the curated ones".
`rules.md` §1 forbids remote resources on a surface that can hold an unlocked vault, and a per-token
logo fetch tells a third party exactly which tokens this wallet holds. That is the same disclosure
the fiat toggle exists to prevent, and it would leak by default.

`web_accessible_resources` is **not** needed and must not be added — it is a release-blocking
forbidden key in `scripts/package-release.mjs`, and extension pages resolve `public/` paths already.

**Circle vs rounded square is load-bearing, not decoration.** Bundled artwork is round; generated
identicons are rounded squares with a 8px radius. The shape tells the user, without a word, whether
this mark means anything or is just derived from an address.

### 7.2 Identicon derivation

Deterministic, synchronous, dependency-free, from the contract address alone.

```
bytes  = the 20 bytes of the lowercased address (0x stripped)
h      = FNV-1a 32-bit over all 20 bytes
         h = 0x811c9dc5
         for b in bytes: h = ((h ^ b) * 0x01000193) >>> 0
shape  = h & 0x7FFF                       // 15 bits
hue    = ((h >>> 16) & 0xFFFF) % 360
```

Grid: 5 columns × 5 rows, mirrored on the vertical axis (columns 3 and 4 mirror 1 and 0). The 15
independent cells are columns 0–2 × rows 0–4; cell `(c, r)` is filled iff bit `r * 3 + c` of
`shape` is set. viewBox `0 0 5 5`, rendered at 28×28.

🔒 **All 20 bytes are folded.** An early draft used only the first four bytes, which lets an
attacker grind a vanity contract address whose identicon matches a token you trust — 2³² is cheap.
Folding the whole address does not make grinding impossible (FNV-1a is not collision-resistant),
which is why the next paragraph exists.

🔒 **THE IDENTICON IS A DIFFERENTIATOR, NOT A SECURITY CONTROL.** It is honest in the useful
direction: two different contracts both claiming `USDT` render visibly differently, so a user who
has seen the real one notices. It is not evidence of anything, and matching artwork must never be
treated as proof that two tokens are the same. The actual defences are the contract address, the
`Unverified` badge, `findSymbolCollision`, and curation. No copy anywhere says or implies that the
mark verifies a token. See OQ-2 on whether security wants SHA-256 instead.

**Colour.** Hue is the only thing colour carries, and shape carries 15 bits against hue's 8.6 — so
the mark stays distinguishable for a colour-blind user. The SVG sets `style={{ '--ic-h': hue }}`
(a number, not a URL — inline `style` is unaffected by the manifest CSP, which sets `script-src`
and `object-src` only) and CSS supplies both palettes:

```
.ident__bg { fill: hsl(var(--ic-h) 45% 24%); }
.ident__on { fill: hsl(var(--ic-h) 72% 66%); }
@media (prefers-color-scheme: light) {
  .ident__bg { fill: hsl(var(--ic-h) 55% 90%); }
  .ident__on { fill: hsl(var(--ic-h) 62% 42%); }
}
```

Both pairs clear 3:1 against each other, so the pattern is readable in either theme.

**Accessibility.** `aria-hidden="true"`, `focusable="false"`, no `<title>`. The row's accessible
name is its symbol and name text. An identicon has no meaning to announce, and announcing
"identicon" on every row is noise.

---

## 8. Import token

### 8.1 Entry

`+ Import token` — a full-width `Button variant="secondary"` beneath the zero toggle,
`data-testid="import-token"`.

🔒 **Hidden entirely when `listChainId` is 1 or 137** (D6). Not disabled — hidden. The custom-token
store is typed `ActiveChainId = 56 | 97`; there is nowhere to write the entry, so a disabled button
would be a control that can never become available. The read-only banner carries the explanation
instead (§9.4).

Tapping it swaps the **Tokens panel content** for the import form. The header, account row, hero,
Send/Receive and tab bar all stay put — the user does not leave Home, and the network they are
importing onto is still named two rows above the field.

### 8.2 States

**idle**

```
Import a token
[ Token contract address ]
[ 0x…                    ]   ← .input--mono
Paste the contract address. QNovaa reads the symbol and decimals from
the contract itself — never from what you type.
[ Look up token ]  [ Cancel ]
```

`Look up token` disabled while the field is empty.

**checking** — button reads `Reading contract…`, disabled; field `readonly`; `aria-busy="true"` on
the panel.

**found (clean)** — a `Card` preview, then the confirm pair:

```
▨  USDC
   Symbol     USDC
   Name       USD Coin
   Decimals   6
   Contract   0x3c49…3359      (full address in .sr-only)
Symbol and decimals were read from this contract, not from your input.
[ Add token ]  [ Cancel ]
```

Decimals are shown, not hidden, because they are the field that decides where the decimal point
lands on every future transfer.

**found (symbol collision)** — the same preview, plus `Alert tone="danger"` carrying **S-61** and
**S-62** above it, and the confirm becomes `Add anyway` at `variant="danger"`.

`findSymbolCollision(listChainId, token)` is called **before** the add is offered — never after,
never as a post-hoc warning on the list.

**duplicate** — `Notice tone="warn"` with **S-54**. The field keeps its value; the user may have
pasted the wrong one of two similar addresses.

**error** — `Notice tone="danger"` with the message for the specific cause. See §8.3.

**added** — the panel closes, the list re-reads, the new row is scrolled into view and briefly
outlined with `--accent`, and **S-63** is announced politely.

### 8.3 Errors — one message per cause

🔒 A generic "couldn't read that address" throws away a diagnosis the core already made. Each
`TokenImportError.reason` gets its own message, and RPC failure is a **fifth, separate** case —
`fetchToken` throws `TokenImportError` for the four reasons only; a network failure propagates as
something else entirely and must not be reported as "this is not a token".

| Cause | Detected | String |
|---|---|---|
| bad address | `checksumAddress` throws, before any RPC | S-55 |
| `not-a-contract` | `TokenImportError` | S-56 |
| `no-decimals` | `TokenImportError` | S-57 |
| `bad-decimals` | `TokenImportError` | S-58 |
| `unreadable` | `TokenImportError` | S-59 |
| RPC unreachable | any other throw | S-60 |

The bad-address check happens locally first, so a typo costs no network round-trip and leaks
nothing.

### 8.4 What is not offered

No search, no token-list URL, no "popular tokens", no autocomplete, no paste-from-clipboard read.
Each would mean either a network call that discloses holdings or a source of addresses this wallet
did not read from chain. 🔒 No address is ever invented: every entry originates from a user-pasted
contract that `fetchToken` then read.

---

## 9. Every state

### 9.1 Loading

First paint is cached-first, so the hero and any cached rows appear instantly.

While token balances are in flight:

- pinned rows render immediately with `—` in the amount slot, never `0.0`;
- the list carries `aria-busy="true"`;
- a `.faint` line under the list reads **S-27**;
- no spinner, no skeleton shimmer. Motion is not information here, and the list is already showing
  the rows — only their numbers are pending.

🔒 **Never render `0` for a balance that has not been read.** A zero that means "unknown" is
indistinguishable from a zero that means "you have none", and that confusion is precisely the
`refreshBalances` bug core fixed in 1.11.

### 9.2 Empty

| Situation | Copy |
|---|---|
| Sign-capable chain, nothing to show | S-28 + S-29, centred, `--text-dim`, with `+ Import token` directly beneath |
| Read-only chain, nothing to show | S-30. No import button (D6). |

Testnet 97 curates nothing and pins nothing, so a fresh testnet wallet lands here by design. The
copy has to make importing feel like the obvious next step rather than an error.

The Networks group still renders beneath an empty token list — the account is not empty just
because this chain's token list is.

### 9.3 RPC error — keep last-known and say so

On a failed refresh the panel keeps whatever it last had. That is already the behaviour of the
`catch` blocks in `BalancesPanel.load()`; what is missing is telling the user.

- `Alert tone="warn"` directly above the list: **S-31**.
- Rows keep their previous values, unchanged and unmarked. Greying them out would suggest the
  numbers are wrong; they are simply not fresh.
- A chain with **no cached entry at all** renders `—` plus the `.faint` sub-line **S-33**, not
  `0.0`.
- The alert is `role="status"` `aria-live="polite"` so it is announced once when it appears.

⚠️ **S-31 says "the last balances QNovaa was able to read" and gives no time**, because token
balances currently carry no timestamp. `ChainBalance` has `fetchedAt`; `TokenBalance` does not. If
core adds one, S-31 becomes `…from {relative time}.` — see OQ-4. Do not invent a timestamp from
render time; it would be a fabricated fact about the user's money.

### 9.4 Read-only chain (1, 137)

Rendered when `listChainId` is 1 or 137. See §6.1 on reachability.

- `+ Import token` is not rendered at all.
- A banner above the list, `Alert tone="warn"`, carries **S-35** then **S-36** — the second line
  is D6's addition explaining that what is listed is the curated set, so the absence of an import
  control reads as a boundary rather than a missing feature.
- Rows render normally. Balances on a read-only chain are real and must be visible.
- No row offers a remove affordance: nothing here was user-added, because nothing can be.

### 9.5 Custom / unverified

A user-added token carries the `Unverified` badge (`warn`) on line 2, and the first such row in the
list is followed once by the `.faint` explanation **S-18**. Once, not per row — repeating it on
every row turns a meaningful warning into wallpaper.

The badge means one specific thing and the copy says exactly that thing: not on QNovaa's curated
list. It is not a claim that the token is bad, and QNovaa makes no claim about what the contract is.

### 9.6 Spoof warning

Two places, same fact:

- **At import** — before the add is offered. `Alert tone="danger"`, **S-61** + **S-62**, confirm
  demoted to `Add anyway` at `variant="danger"`.
- **In the list** — `Duplicate symbol` badge (`danger`) plus detail line **S-20**, for as long as
  the token remains imported.

S-62 names **both** addresses, truncated, with both full addresses in `.sr-only`. The address is
the only identifier a deployer cannot forge, so the address is what the warning shows.

The warning describes what is true — two contracts, one symbol — and states that scam tokens are
made this way. It does not assert intent about this particular contract, because we cannot know it.

---

## 10. Every user-facing string

One block, for claims review. Nothing user-facing ships that is not here. **47 new strings**
(S-3, S-5, S-6, S-12, S-13, S-15, S-16, S-17, S-18, S-19, S-20, S-21, S-22, S-23, S-24, S-26,
S-27, S-28, S-29, S-30, S-31, S-32, S-33, S-35, S-36, S-37, S-38, S-39, S-40, S-43, S-44, S-45,
S-48, S-49, S-50, S-51, S-52, S-53, S-56, S-57, S-58, S-59, S-60, S-61, S-62, S-63, S-66); the
rest already ship today or come from chain/registry data.

`{chain}` = `chainConfig(id).name`. `{symbol}`, `{name}`, `{n}` interpolate at render.

### Header and account

| id | string | status |
|---|---|---|
| S-1 | `QNovaa` | existing |
| S-2 | `BNB Smart Chain` / `BNB Smart Chain Testnet` / `Ethereum` / `Polygon` | registry data |
| S-3 | `Network: {chain}. Opens settings.` (aria-label) | **new** |
| S-4 | `Account 1` | existing |
| S-5 | `Copy full address` (aria-label) | **new** |
| S-6 | `Address copied` (live region) | **new** |
| S-7 | `Copied ✓` | existing |

### Hero and actions

| id | string | status |
|---|---|---|
| S-8 | `—` | existing |
| S-9 | `Send` | existing |
| S-10 | `Receive` | existing |
| S-11 | `≈ {value}` | existing |
| S-12 | `Write down your recovery phrase before you send or receive. Without it, nothing on this device can be restored — by you, or by us.` | **new** |

### Tabs

| id | string | status |
|---|---|---|
| S-13 | `Tokens` | **new** |
| S-14 | `Activity`, `PQ Lab` | existing |
| S-15 | `Wallet sections` (nav aria-label) | **new** |
| S-16 | `Available once your recovery phrase is backed up.` | **new** |

### Token list

| id | string | status |
|---|---|---|
| S-17 | `Tokens on {chain}` (list aria-label) | **new** |
| S-18 | `Unverified means you added this contract yourself — it isn't on QNovaa's curated list. QNovaa read its symbol and decimals from the contract, and makes no claim about what it is.` | **new** |
| S-19 | `Unverified` (badge) | **new** |
| S-20 | `{symbol} is also the symbol of a curated contract on {chain}. These are different contracts. Check the address before you send anything.` | **new** |
| S-21 | `Duplicate symbol` (badge) | **new** |
| S-22 | `Remove {symbol} from your token list` (aria-label) | **new** |
| S-23 | `Remove {symbol}?` | **new** |
| S-24 | `Remove` | **new** |
| S-25 | `Cancel` | existing |
| S-26 | `{symbol} removed from your list.` (live region) | **new** |
| S-27 | `Reading balances…` | **new** |
| S-28 | `No tokens yet.` | **new** |
| S-29 | `Import one by contract address to see its balance here.` | **new** |
| S-30 | `None of the curated tokens for {chain} have a balance on this account.` | **new** |
| S-31 | `Couldn't refresh. Showing the last balances QNovaa was able to read.` | **new** |
| S-32 | `Other networks` (group label) | **new** |
| S-33 | `Not read yet` | **new** |
| S-34 | `Read-only` (badge) | existing |
| S-35 | `You can hold assets on {chain}, but QNovaa can't sign transactions there.` | **new** |
| S-36 | `This is QNovaa's curated token list for {chain}. Importing a token isn't available on this network.` | **new** |
| S-37 | `Show zero balances ({n})` | **new** |
| S-38 | `Hide zero balances` | **new** |

### Import

| id | string | status |
|---|---|---|
| S-39 | `+ Import token` | **new** |
| S-40 | `Import a token` | **new** |
| S-41 | `Token contract address` | existing |
| S-42 | `0x…` | existing |
| S-43 | `Paste the contract address. QNovaa reads the symbol and decimals from the contract itself — never from what you type.` | **new** |
| S-44 | `Look up token` | **new** |
| S-45 | `Reading contract…` | **new** |
| S-46 | `Add token` | existing |
| S-47 | `Cancel` | existing |
| S-48 | `Add anyway` | **new** |
| S-49 | `Symbol` | **new** |
| S-50 | `Name` | **new** |
| S-51 | `Decimals` | **new** |
| S-52 | `Contract` | **new** |
| S-53 | `Symbol and decimals were read from this contract, not from your input.` | **new** |
| S-54 | `That token is already in your list.` | existing |
| S-55 | `Not a valid address (check the EIP-55 checksum).` | existing |
| S-56 | `There's no contract at that address. A token lives at a contract — a wallet address won't work here.` | **new** |
| S-57 | `That contract didn't say how many decimals it uses, so QNovaa can't scale amounts safely. It won't be imported.` | **new** |
| S-58 | `That contract reports a decimals value QNovaa can't use. It won't be imported.` | **new** |
| S-59 | `That contract didn't return a symbol QNovaa can display. It won't be imported.` | **new** |
| S-60 | `Couldn't reach {chain} to check that address. Try again.` | **new** |
| S-61 | `This contract copies a curated token's symbol.` | **new** |
| S-62 | `It reports {symbol} — the same symbol as {name} at {curated address}. This is a different contract, at {candidate address}. Scam tokens are made exactly this way. Only add it if you know precisely what it is.` | **new** |
| S-63 | `{symbol} added to your token list.` (live region) | **new** |

### Footer

| id | string | status |
|---|---|---|
| S-64 | `Unlocked` / `Locked` | existing |
| S-65 | `Backed up` / `Backup required` | existing |
| S-66 | `Lock` | **new** (shortened from `Lock now`) |
| S-67 | `Wipe wallet` | existing |
| S-68 | `This erases the wallet from this device.` … | existing, unchanged |

### Claims check

Scanned against `rules.md` §3 and the seven `pass3-claims.mjs` rules:

- No `quantum-proof` / `quantum-safe`. Home makes no PQ claim at all; the only PQ surface is the
  tab label `PQ Lab`, and the pinned claim string in `PqLabScreen.tsx` is untouched.
- No `verified on-chain` / `on-chain verification`. The word "curated" is used for the registry
  everywhere a reader might otherwise infer an audit, and "verified" survives only as the negative
  `Unverified`, whose meaning S-18 defines explicitly.
- No `military-grade`, `unbreakable`, `bank-grade`, `uncrackable`, `100% secure`.
- No `FIPS`-anything. No `FALCON`. No `FIPS 206`.
- No `QWallet` / `NovaWallet`.
- No `TODO` / `FIXME` / `TBD` / `Lorem ipsum`.
- No string claims a token is safe, legitimate, endorsed, or checked by QNovaa. S-18 and S-36 are
  written to say the opposite in plain words.

---

## 11. Accessibility

### 11.1 Focus order

DOM order equals visual order, so no `tabindex` above 0 is needed anywhere. On Home:

1. network pill (`goto-settings`)
2. copy address
3. `Send`
4. `Receive`
5. `Tokens` · `Activity` · `PQ Lab`
6. per token row: remove `✕` (user-added rows only) — the row itself is not focusable, it is a
   list item, not a control
7. zero-balance toggle
8. `+ Import token`
9. `Lock`
10. `Wipe wallet`

Inside the import panel, focus moves to the address field on open and returns to `+ Import token`
on cancel. After a successful add, focus lands on the new row's remove button — the user's next
plausible action if they realise they pasted the wrong contract.

The token panel scrolls; a focused control inside it must be scrolled into view by the browser's
default behaviour, which requires the scroll container to be the panel itself and not an ancestor.

Focus is always visible: `:focus-visible` gets the existing `box-shadow: 0 0 0 3px
var(--accent-ring)`. No control removes an outline without replacing it.

### 11.2 Hit targets

| Control | Size |
|---|---|
| `Send`, `Receive`, `+ Import token` | full width × 40 |
| tab bar entries | ~113 × 34 |
| copy address | 32 × 32 |
| remove `✕` | 32 × 32 |
| network pill | auto × 26, padding widened to 8px vertical |
| zero-balance toggle | text × 24, padded to 32 vertical hit area |

All clear WCAG 2.2 SC 2.5.8 Target Size (Minimum), 24×24. They do not all reach the 44×44 of SC
2.5.5 (AAA) — in a 380×540 fixed surface, 44px on secondary controls would cost roughly two token
rows. Stated plainly rather than glossed: primary actions get 40px, secondary controls get 32px,
nothing goes below 24, and no two interactive targets touch.

### 11.3 What a screen reader announces

- **Account row**: `Account 1. 0x` + the full 42 characters (from the `.sr-only` span, §4.2), then
  `Copy full address, button`.
- **Network pill**: `Network: BNB Smart Chain. Opens settings, button.`
- **Hero**: `1.5382 BNB. BNB Smart Chain.` The hero is **not** a live region — announcing a balance
  every time a background refresh lands is noise, and the number is not something the user asked
  for at that moment.
- **Tab bar**: `Wallet sections, navigation. Tokens, current page, button. Activity, button. PQ Lab,
  button.`
- **Token row**: `USDC. USD Coin (bridged). Unverified. 1204.55 USDC.` The exact unrounded amount
  comes from the `.sr-only` span, so the truncation in §6.3 never reaches assistive technology.
- **Live regions** — one `aria-live="polite"` `role="status"` region near the end of the screen,
  reused for S-6, S-26, S-63, and S-31. Polite, never assertive: none of these interrupt anything
  the user is doing. Errors inside the import panel are associated with the field via
  `aria-describedby` and announced by the field, not by the shared region.
- The identicon and any bundled artwork are `aria-hidden="true"` with `alt=""` — decorative, and
  a mark that carries no verified meaning must not announce one.

### 11.4 `prefers-reduced-motion`

`styles.css` already kills all animation and transition under the media query, and everything in
this spec inherits it. Additionally:

- No state in this design is communicated by motion alone. Copy confirmation is a **text** swap to
  `Copied ✓` plus a live-region announcement, not a fading toast.
- Tab changes are route changes and must not slide, cross-fade, or animate a moving underline. The
  underline snaps.
- The newly added row's brief `--accent` outline (§8.2) is a static outline held for 1200ms, not a
  pulse or a flash. Under reduced motion it is unchanged, because it does not move.
- The identicon is static SVG. Nothing generative animates.

### 11.5 Colour is never the only channel

- `Read-only` is a badge with **text**, not a grey treatment.
- `Unverified` and `Duplicate symbol` are badges with text; their tone reinforces.
- Testnet is signalled by the pill's **name** first and its `warn` tone second.
- Identicon hue is secondary to identicon shape (§7.2).

---

## 12. Open questions — flagged, not resolved

**OQ-1 — Is a read-only chain's token list reachable in 1.11? (blocking for §9.4)**
D6 and D7 specify behaviour for chains 1 and 137, but `ActiveChainId` is typed `56 | 97` and no
route on Home sets a different `listChainId`. Two ways forward:
*(a)* the `Other networks` rows become buttons that change `listChainId` only — never the active
chain, never a storage write, with Send/Receive still bound to the active chain and a persistent
banner. This is a **view** scope, not a network picker, so it does not touch `network.spec.ts:207`
— but it is adjacent enough to ADR-027 that security should rule on it, not me.
*(b)* keep the rows inert; the read-only variant ships as specified but unreachable until v0.3.
I have specified everything so that either answer is a small change. **I recommend (b) for 1.11**,
on the grounds that ADR-027's whole lesson is that "which network am I looking at?" must never
become a question the user has to keep answering — but I am not the right role to close it.

**OQ-2 — FNV-1a or SHA-256 for the identicon?**
FNV-1a is synchronous, dependency-free, and renders in the same frame. It is not
collision-resistant, so a determined attacker can grind a contract address whose identicon matches
a token you trust. WebCrypto SHA-256 removes that, at the cost of an async, memoised derivation and
one frame without artwork. §7.2 already states in the strongest terms that the mark is not a
security control, which is why I specified FNV-1a — but this is a security judgement, so
**security-reviewer decides**.

**OQ-3 — The one bundled PNG contradicts its own row.**
`token-icons.ts` maps `0x8289542061779907B3898634DAc40e91eDA068B0` to USDT-resembling artwork, and
its own comment says this is **not** Tether's canonical BSC USDT
(`0x55d398326f99059fF775485246999027B3197955`, which *is* curated and pinned). Under D1's rule as
written, that contract renders with real-looking USDT artwork **and** an `Unverified` badge —
artwork saying "this is the real thing" next to a badge saying "we make no claim". That is the exact
juxtaposition a spoof needs. **Recommended rule change:** bundled artwork applies only when the
address is in `CURATED_TOKENS[listChainId]` *and* in `token-icons.ts`; otherwise identicon. D1 says
the entry stays, so I have not silently overridden it — founder call.

**OQ-4 — Token balances have no `fetchedAt`.**
`ChainBalance` carries one; `TokenBalance` does not, so S-31 cannot say *how* stale the numbers
are. Either core adds a timestamp to `TokenBalance` (small, and it would let the UI say "as of 2
minutes ago"), or S-31 stays timeless. I have written S-31 timeless so it is honest either way. Do
**not** synthesise a time from render time.

**OQ-5 — `TokenInfo.logo` vs `tokenIconFor()`.**
Registry v2 added an optional `logo` field, and `settings/token-icons.ts` still exists as the
address-keyed seam. Nothing currently populates `logo`. This spec uses `tokenIconFor()` only, to
keep exactly one seam. If `logo` is meant to be the future path, say so and I will respecify —
having two is how a symbol-keyed or chain-supplied lookup eventually slips into one of them.

**OQ-6 — `visibleBalances()` is superseded on this path.**
Home cannot use it (§6.2) because it hides pinned zero-balance tokens. Either extend it in core to
take a `showZero`/pinned-aware predicate, or leave it and accept that knip may flag it. Core is
already handed off, so I have specified the filter in the UI.

**OQ-7 — Is `Add anyway` a strong enough gate on a spoof token?**
Adding a token is not a fund-moving action, so I did not specify a typed confirmation (that weight
is reserved for wipe). But a spoof token in the list is a step on the path to a fund-losing send.
If security wants more friction, the natural next rung is a checkbox — `I know this is not
{name}` — rather than a typed word.

**OQ-8 — `goto-settings` moves onto the network pill.**
This preserves all nine e2e call sites (all `.click()`) but changes the control's visible text from
`Settings` to the chain name, and removes the standalone `Settings` button from Home. Confirm no
manual QA script or screenshot test depends on a button labelled `Settings` being present.

**OQ-9 — `Lock now` shortens to `Lock`, and `Wipe wallet` moves into the footer row.**
No e2e asserts the `lock` testid, and `wipe` is clicked directly (three specs) so it stays visible
and directly clickable — not behind an overflow menu. But `Wipe wallet` becomes a small
danger-tinted text button rather than a full-width one. It still opens the unchanged typed-`WIPE`
confirmation with full danger weight. `rules.md` says destructive actions must not look like
ordinary ones; a small danger-coloured entry point that is harder to hit by accident arguably
serves that better than a full-width button, but the change is mine and security should confirm it.

**OQ-10 — Where does the version string go?**
`brand__meta` currently carries `v{version}` on the welcome screen and the pill now occupies that
slot on Home. Home does not show a version today, so nothing is lost — but if the version is wanted
on Home, it needs a home, and the only spare space is the footer row.

---

## 13. Definition of done for the implementer

- [ ] All 55 existing e2e specs still pass, with no testid renamed or removed.
- [ ] `address` still yields the full 42-character string; `address-short` carries the truncation.
- [ ] `active-balance` text is the number alone.
- [ ] `balance-1`, `balance-56`, `balance-97`, `balance-137` still contain the chain name, the
      `Read-only` badge, and the amount.
- [ ] `goto-activity`, `goto-pqlab`, `goto-settings`, `wipe`, `lockstate`, `receive-state`,
      `goto-send`, `goto-receive` all present and clickable from Home.
- [ ] No new `chrome.storage` key.
- [ ] `manifest.json` untouched. No `web_accessible_resources`.
- [ ] No network request originates from artwork, and none originates from the token list at all
      unless fiat is explicitly on.
- [ ] Every token amount formatted with `token.decimals`.
- [ ] `pnpm compliance` pass 3 clean; every user-facing string traceable to §10.
- [ ] Both palettes checked; `--brand` used only on `Mark`.
- [ ] Every open question in §12 answered in `docs/1.11/ui-notes.md`, including the ones answered
      by "we did what the spec said".
