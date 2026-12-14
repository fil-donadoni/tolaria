# Frontend Component Rules — resident index

**This file is the index; the full text is `src/CLAUDE.md`**, loaded on demand
at the first read of a file under `src/`.

- **ONE component per file** — no exceptions; visual state computation goes in
  named functions or dedicated files.
- `useGameContext()` for shared game state — never prop-drill GameState.
- **Catalogue first**: `docs/guides/design-system-catalogue.md`.
- **All UI text MUST be in English.**
- Types from `convex/`, constants/helpers from `convex/gre/constants.ts`;
  authority stays server-side (ADR 0074) — CLAUDE.md § Code Organization,
  § Key boundary.
- After changes: targeted `bunx vitest run <paths touched>`. No PR owes a
  browser walk (ADR 0191 §5); `bun run check:ui --surface=<ids>` is the tool
  when you want to see a change (`chrome-debug.md`).
