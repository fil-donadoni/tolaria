---
paths:
    - "src/**"
---

# Browser Verification Rules — index

**This file is the index; the full text is `src/CLAUDE.md`** § Browser
verification.

No PR owes a browser walk (ADR 0191 §5, §6). `bun run check:ui --surface=<ids>`
is a tool for when you want to SEE a change: happy-dom has no layout. Measure,
never eyeball. Gameplay checks use solo mode, one user in both seats.
