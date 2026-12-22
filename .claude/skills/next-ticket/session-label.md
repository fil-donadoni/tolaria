# Label the session (attended only)

Reached from `SKILL.md` § 2.

**Label the session** (attended only, `--resume` too: skip when
  `GITHUB_ACTIONS=true` or when the owner's `mcp__session-label__label_session`
  tool is absent): call it with `title` = `<N> <summary>`, the summary the
  issue title in AT MOST three words, and `color` by the first match:
  `health-red` or `area:workflow` → `red`; `area:game-bot` → `pink`;
  `area:mechanics` or `area:cards` → `green`; `area:ui-ux` → `cyan`; else
  no `color`. It queues `/rename` and `/color`, run once the session is idle.
