# Step 1.11 — handoff artifacts

Orchestration: **ux-designer → core-engineer → frontend-engineer → security-reviewer → fixes →
security re-check.** Each role hands the next a short artifact rather than a conversation.

| File | Written by | Contains |
|---|---|---|
| `spec.md` | ux-designer | Layout, full state set, every user-facing string, accessibility |
| `core-notes.md` | core-engineer | What landed in `packages/core`, caller-visible behaviour changes |
| `ui-notes.md` | frontend-engineer | Components added, new strings, where the spec proved wrong |
| `review.md` | security-reviewer | Severity-ranked findings; can BLOCK |
| `logo-attribution.md` | frontend-engineer | Source + licence for every bundled token mark (1.11.5) |

Agent definitions live in `.claude/agents/`. Each is scoped to one directory on purpose:
core-engineer never touches React, frontend-engineer never touches `packages/core`, ux-designer
writes no code at all, and security-reviewer writes no features.

🔒 `rules.md` outranks every artifact here, including an approved spec.
