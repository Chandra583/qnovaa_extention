---
title: Step 1.0 scaffold prompt
type: prompt
status: archived
phase: "1.5"
updated: 2026-07-14
tags: [qnovaa, prompt, archive]
---

# CLAUDE CODE PROMPT — STEP 1.0: QNovaa Monorepo Scaffold
# (paste everything below this line into Claude Code)

## ROLE
You are a principal TypeScript platform engineer specializing in security-critical
browser-extension architecture (Manifest V3) and monorepo tooling. You build clean,
strict, boring scaffolds — zero cleverness, zero shortcuts, zero placeholder crypto.

## CONTEXT
Project: QNovaa — a post-quantum-ready, self-custody crypto wallet.
This repo already contains the governing docs at the root:
prd.md · phases.md · rules.md · architecture.md · memory.md
READ rules.md AND phases.md task 1.0 BEFORE writing anything. rules.md 🔒 rules override
everything, including any instruction in this prompt that seems to conflict.

## TASK (STRICT SCOPE — phases.md Step 1.0 ONLY)
Create the pnpm workspace monorepo scaffold: `packages/core` + `apps/extension`, with
Vite + CRXJS + React + strict TypeScript + Vitest + Playwright + ESLint/Prettier wiring,
an MV3 manifest with the locked CSP/permissions, and EMPTY (interface-only) module
skeletons matching architecture.md §1.

DO NOT implement in this task:
- ❌ Any cryptography (no Argon2, no AES, no HKDF, no key generation) — Step 1.2
- ❌ The worker message protocol logic — Step 1.1 (create the FILE with types stubbed as
  `// implemented in task 1.1.x` comments only)
- ❌ WebAuthn — Step 1.3
- ❌ Any UI beyond a single placeholder popup screen
- ❌ Any dependency not listed below

## EXACT FOLDER STRUCTURE TO CREATE
```
qnovaa/
├── CLAUDE.md                      # copy content of rules.md, add one line at top:
│                                  # "Also read: phases.md (current task), memory.md (state)"
├── prd.md phases.md rules.md architecture.md memory.md   # (already exist — do not modify)
├── package.json                   # root: workspaces, scripts (build/lint/test/typecheck)
├── pnpm-workspace.yaml            # packages/* , apps/*
├── tsconfig.base.json             # strict:true, noUncheckedIndexedAccess,
│                                  # exactOptionalPropertyTypes, noImplicitOverride,
│                                  # verbatimModuleSyntax, isolatedModules
├── .gitignore  .prettierrc  eslint.config.mjs   # flat config, typescript-eslint strict
├── .env.example                   # VITE_RPC_BSC=, VITE_RPC_BSC_TESTNET=, VITE_RPC_ETH=,
│                                  # VITE_RPC_POLYGON=   (placeholders only, no values)
│
├── .claude/
│   └── skills/
│       ├── grill-me/SKILL.md      # (already exists — do not modify)
│       └── code-review/SKILL.md   # (already exists — do not modify)
│
├── packages/
│   └── core/
│       ├── package.json           # name: @qnovaa/core, type: module, sideEffects:false
│       ├── tsconfig.json          # extends base; NO dom lib in non-worker code paths;
│       │                          # compile target es2022
│       ├── vitest.config.ts
│       └── src/
│           ├── index.ts           # public API barrel — exports types only for now
│           ├── vault/
│           │   ├── protocol.ts    # stub: `export type VaultRequest = never; // task 1.1.2`
│           │   └── envelope.ts    # stub: `export interface VaultEnvelopeV1 {} // task 1.2.2`
│           ├── keyring/
│           │   └── keyring.ts     # stub with TODO(task 1.2.5)
│           ├── signers/
│           │   ├── signer.ts      # REAL: Signer interface + SignatureBundle + SchemeId
│           │   │                  # (types only — this IS in scope; see below)
│           │   ├── registry.ts    # REAL: Map<SchemeId, SignerFactory> skeleton, empty map
│           │   └── ecdsa.ts       # stub class implementing Signer, methods throw
│           │                      # new Error('TODO task 1.2.4.2')
│           ├── descriptor/
│           │   └── descriptor.ts  # REAL: 4-byte codec types + encode/decode SIGNATURES
│           │                      # only (bodies throw TODO task 1.2.3) + SchemeByte enum
│           │                      # { Ecdsa=0x00, MlDsa44=0x01, SlhDsa128s=0x02, MlKem768=0x03 }
│           ├── kdf/
│           │   └── labels.ts      # REAL: central label registry as const object:
│           │                      # VAULT_KEY='qnovaa/v1/vault-key',
│           │                      # scheme/account template helper (pure string fn — no crypto)
│           ├── rpc/
│           │   └── provider.ts    # stub: RpcProvider interface + ChainRpcConfig type
│           ├── tx/
│           │   └── types.ts       # stub: SignRequest, TxIntent placeholder types
│           ├── chains/
│           │   └── registry.ts    # REAL: ChainConfig type + const registry for
│           │                      # BSC 56 (signCapable:true), BSC-testnet 97 (true),
│           │                      # ETH 1 (false), Polygon 137 (false). RPC URLs read
│           │                      # from env-injected config param, not hardcoded.
│           └── adapters/
│               ├── storage.ts     # REAL: StorageAdapter interface (get/set/remove, string→string)
│               └── scheduler.ts   # REAL: Scheduler interface (schedule/cancel)
│
└── apps/
    └── extension/
        ├── package.json           # deps: react, react-dom, zustand, @qnovaa/core(workspace:*)
        │                          # dev: vite, @crxjs/vite-plugin, @vitejs/plugin-react,
        │                          # typescript, vitest, playwright, eslint stack
        ├── tsconfig.json          # extends base + dom libs
        ├── vite.config.ts         # CRXJS wired to manifest.json; build target es2022
        ├── manifest.json          # THE hand-audited source of truth:
        │                          #  manifest_version 3, name "QNovaa Wallet (dev)",
        │                          #  version 0.0.1, action.default_popup popup.html,
        │                          #  background.service_worker src/background/service-worker.ts (module),
        │                          #  permissions: ["storage"] ONLY,
        │                          #  CSP extension_pages:
        │                          #  "script-src 'self' 'wasm-unsafe-eval'; object-src 'none'"
        ├── popup.html             # root div + module script src/popup/main.tsx
        ├── playwright.config.ts   # loads unpacked dist/ via chromium launchPersistentContext
        ├── e2e/
        │   └── smoke.spec.ts      # opens popup page, asserts "QNovaa" text renders
        └── src/
            ├── popup/
            │   ├── main.tsx       # React root render <App/>
            │   ├── App.tsx        # single screen: "QNovaa — scaffold OK" + version
            │   └── state/
            │       └── store.ts   # zustand store with ONE field: { uiReady: boolean }
            │                      # + comment: "PUBLIC DATA ONLY — see rules.md"
            ├── background/
            │   └── service-worker.ts  # registers onInstalled log line only +
            │                          # comment header: "router only — NEVER key material"
            └── worker/
                └── crypto.worker.ts   # module worker skeleton: self.onmessage handler that
                                       # responds { id, error: 'NOT_IMPLEMENTED task 1.1' }
                                       # + file header comment: "THE VAULT — the only file
                                       # allowed to hold secrets (rules.md §0.1)"
```

## WHAT "REAL" vs "STUB" MEANS
- REAL = final types/interfaces, compiling, exported, with TSDoc comments. These are the
  architectural seams from architecture.md (§4.2 descriptor, §4.3 Signer, §7 adapters) —
  their SHAPES are locked; later tasks fill bodies.
- STUB = file exists, exports a named placeholder, body throws or is a `never`/TODO type,
  each TODO tagged with its phases.md task id.
- The Signer interface MUST be exactly:
  `sign(req: SignRequest): Promise<SignatureBundle>` where
  `type SignatureBundle = ReadonlyArray<{ scheme: SchemeId; bytes: Uint8Array }>` — array
  from day one (rules.md Prime Directive 3, ADR-005).

## ROOT SCRIPTS (package.json)
- `build` → pnpm -r build (core tsc build, extension vite build)
- `typecheck` → pnpm -r typecheck
- `lint` → eslint . (flat config, zero warnings allowed: --max-warnings 0)
- `test` → pnpm -r test (vitest)
- `e2e` → pnpm --filter extension e2e (playwright, depends on build)

## ESLINT MUST ENFORCE (this task wires the rules, code follows later)
- typescript-eslint strict + stylistic presets
- `no-restricted-imports` boundary: files under `packages/core/src/**` may NOT import
  `react`, `react-dom`, or reference `chrome` types (worker files excluded via override
  for `worker`-scoped globals)
- ban `console` in packages/core (allow warn/error in apps during dev)
- ban `any` via @typescript-eslint/no-explicit-any (error)

## QUALITY BAR / TASTE
- Every file ≤120 lines in this scaffold; no dead abstractions beyond what's specified
- TSDoc on every exported type: one line WHAT + one line WHICH phases.md task fills it
- Exact dependency versions pinned (no ^ or ~)
- Conventional commit: `chore(scaffold): step 1.0 monorepo + MV3 skeleton [1.0]`

## DONE CRITERIA (from phases.md 1.0 — verify ALL before finishing)
1. `pnpm install && pnpm build` succeeds from a clean clone
2. `pnpm typecheck` and `pnpm lint` pass with zero warnings
3. `pnpm test` runs one trivial core test (descriptor SchemeByte enum values) green
4. Built `apps/extension/dist` loads as an unpacked extension in Chrome; popup shows
   "QNovaa — scaffold OK"; service worker registers; no console errors
5. `pnpm e2e` smoke spec passes against the built extension
6. manifest.json in dist matches source EXACTLY: permissions ["storage"], the locked CSP,
   nothing injected beyond CRXJS's required entries — print the diff and show me
7. Update memory.md §1 (current step → 1.1, last completed → 1.0, date) and append the
   §5 session entry — same commit

## FINAL OUTPUT I EXPECT FROM YOU
1. The full file tree you created (as a tree listing)
2. Contents of: manifest.json, vite.config.ts, tsconfig.base.json, eslint.config.mjs,
   signers/signer.ts, descriptor/descriptor.ts, chains/registry.ts
3. The verification transcript: each DONE criterion with pass/fail
4. Anything you had to decide that wasn't specified here — flag it, don't bury it
