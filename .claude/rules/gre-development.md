---
paths:
    - "convex/**"
---

# GRE Development Rules — index

**This file is the index; the full text is `convex/CLAUDE.md`.** Every `§`
anchor the codebase cites resolves there.

- A new card's effect is an **Effect Script by default** (ADR 0045); a missing
  Op is an issue, not a reason for `resolve()`.
- A mechanic is implemented WHOLE: every subrule of its CR section, on every
  surface (GRE, mutation, projection, UI, Bot, serialization, lowering).
- Print the rule, never recall it (`bun run cr <id>`); every mechanic cites it.
- Engine identifiers name the MECHANIC, never the card (issue #1917).
- A test you have never seen fail is not evidence (`bun run proof`). SURFACE
  assertions go through `projectPublicState` / `buildTriggerStateView`.
