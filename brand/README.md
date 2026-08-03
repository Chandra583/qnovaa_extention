# QNovaa brand assets

**Product = QNovaa. Token = QNC.** Never QWallet/NovaWallet (rules.md §3).

Everything in `lockup/`, `mark/`, `store/` and `apps/extension/public/` is **generated** from
`source/` by `scripts/brand-assets.mjs`. Don't hand-edit them — regenerate:

```
pnpm brand:assets   # regenerate + run the check suite
pnpm brand:check    # CI gate: regenerate in memory, fail if the committed files drifted
```

## Primary vs. secondary

| | Use | Why |
|---|---|---|
| **Purple — PRIMARY** | Everywhere by default: app UI, store listing, site, social, decks | It's the brand colour, and it works on both light and dark grounds |

> **Scope note (2026-07-31, revised):** "everywhere" now holds literally for the site too —
> qnovaa.com's whole palette was rebased on this purple, and its previous teal/lime accents are
> gone. An earlier note here described a purple-mark-on-teal-UI split; that was superseded the same
> day by the founder's decision to derive the site palette from the logo.
>
> The site still runs **two** purples for the same reason the extension does: `#7030F0` measures
> 5.74:1 on its light surface but **3.10:1 on its dark one**, so dark surfaces use the lifted
> `#8b5cf6` (4.57:1). The `--brand` vs `--accent` lesson generalises — one purple cannot carry text
> on both grounds. See `qnovaa-site/site-rules.md` §2.
>
> The site uses `lockup/qnovaa-lockup-{purple,white}.png` directly in its header and footer. They
> are generated here; if the logo changes, regenerate and re-copy rather than editing the copies.
| **Black — secondary** | Light-background print, press/legal one-pagers, single-colour reproduction, embossing | Mono only |
| **White — secondary** | Dark or coloured grounds, including the purple store tiles | Generated, not delivered |

The deciding factor for purple as primary is that the product is dark-first: the popup background is
`#0a0d18`, where the black lockup is **invisible**. Purple measures 3.11:1 there — it clears WCAG
1.4.11's 3:1 bar for graphics (a logo is not text).

## Colour

The delivered art is **not a flat purple**. Every glyph carries its own left→right gradient,
measured `#7E34F3` → `#5921ED`. When a single solid is required, use the alpha-weighted mean:

**`#7030F0`** — the canonical brand solid.

In the extension this is the `--brand` CSS token (`src/popup/styles.css`), which is
deliberately **separate from `--accent`**:

- `--accent` (`#7c5cff` dark / `#6b4eff` light) is the *interactive* tint — link text, focus rings,
  the primary-button gradient. It sits at ~4.5:1 because it has to carry text contrast.
- `--brand` is *only* ink for the mark. `#8b5cf6` on dark (lifted for legibility at small stem
  widths), `#7030F0` on light (the exact delivered value).

Do not merge the two. Repointing `--accent` at the brand purple would drag every link and focus
ring down to 3.11:1.

## Clear space

**95px on all four sides** at the master's native size — half the lockup height. That's why the
`-clearspace` canvas is exactly 1384×380 (380 = 2 × 190). Scale the rule proportionally; never
crowd the lockup tighter than half its own height.

## What's here

| File | Size | Notes |
|---|---|---|
| `source/qnovaa-logo-purple.png` | 1415×2000 | **Delivered master.** Artwork is a 1194×190 band; the rest is empty canvas |
| `source/qnovaa-logo-black.png` | 1415×2000 | Delivered mono master |
| `lockup/qnovaa-lockup-{purple,black,white}.png` | 1194×190 | Trimmed to content. Aspect 6.28:1 |
| `lockup/…-clearspace.png` | 1384×380 | With the 95px clear space baked in |
| `mark/qnovaa-mark-{purple,black,white}.png` | 193×190 | Hexagon-Q alone — the only near-square element |
| `store/promo-440x280-*.png` | 440×280 | Chrome Web Store small promo tile (required) |
| `store/marquee-1400x560-*.png` | 1400×560 | Store marquee (only used if Google features us) |
| `../apps/extension/public/icon-{16,32,48,128}.png` | — | Bundled toolbar/store icons, wired in `manifest.json` |

Each store size ships three grounds. **Upload the `-white-bg` or `-purple-bg` one.** The
`-transparent` variant is a source file, not an upload: Google composites tiles over a
theme-dependent surface, and purple ink on a dark theme lands at ~2.6:1.

## Rules that constrain these assets

- **The in-app mark is NOT one of these PNGs.** It's an inline SVG in `src/popup/ui.tsx`, because
  rules.md §1 bans third-party and image assets on a surface that can hold an unlocked vault. That
  component is also the **vector master** — the delivered art was raster-only and the source PDF is
  gone, so large-format work should come from its geometry, not from upscaling `mark/`.
- **Toolbar icons must be PNG.** Chrome MV3 does not accept SVG for `action.default_icon`. These are
  our own rasters on the browser-chrome surface, not third-party code.
- **Never add `web_accessible_resources`** to expose these. It's a release-blocking forbidden key in
  `scripts/package-release.mjs`; extension pages can reference `public/` files without it.

## Outstanding

Ask the designer for the **SVG or AI source**. These are PNG rasterizations of a lost PDF. Nothing
currently needed exceeds the source resolution (the 1194px lockup covers even the marquee), so this
is not blocking — but there is no vector fallback for anything larger, and the mark's 193px is thin
provenance for a brand that will outlive this repo.
