# Frontend Component Rules — resident index

**This file is the index; the full text is `src/CLAUDE.md`**, loaded on demand
at the first read of a file under `src/`.

- **ONE component per file**; visual state computation goes in named functions
  or dedicated files.
- `useGameContext()` for shared game state — never prop-drill GameState.
- **Catalogue first**: `docs/guides/design-system-catalogue.md`.
- **All UI text MUST be in English.**
