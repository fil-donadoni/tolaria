---
paths:
    - "src/**"
---

# Frontend Component Rules

- **ONE component per file**; visual state computation goes in named functions
  or dedicated files.
- `useGameContext()` for shared game state — never prop-drill GameState.
- **Catalogue first**: `docs/guides/design-system-catalogue.md`.
- **All UI text MUST be in English.**
