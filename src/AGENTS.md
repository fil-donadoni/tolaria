<!-- GENERATED FILE — DO NOT EDIT.
     Source: src/CLAUDE.md
     Regenerate: bun run agents:build
     Guarded by: scripts/__tests__/agents-md-drift.test.ts
     Edit the source, never this file. -->

# Frontend & browser-verification rules

Loaded **on demand** — this file enters context the first time a session reads
a file under `src/`, and costs nothing to a session that never does. The
resident indexes are `.claude/rules/frontend-components.md` and
`.claude/rules/chrome-debug.md`; this is the full text they point at.

## Component structure

- ONE component per file — no exceptions
- Extract visual state computation into named functions or dedicated files
- Use `useGameContext()` for shared game state — never prop-drill GameState
- All UI text MUST be in English

## Type safety

- Import types from `convex/` (source of truth) — never define local game types
- Import constants/helpers from `convex/gre/constants.ts` — no local copies
- Frontend MAY import pure engine modules from `convex/gre/` and `convex/limited/` (client Brain, Draft Lab) — no **authority**: no client-side engine run yields persisted or trusted state; every real move goes through a public `convex/game.ts` mutation, re-validated server-side (ADR 0074)

## After changes

- Targeted `bunx vitest run <paths touched>`; `land:ready` runs `tsc`, the gate the rest (ADR 0191)
- `bun run check:ui --surface=<ids>` when you want to SEE the change — a tool, never owed (§ below)

## Browser verification

**No PR owes a browser walk** (ADR 0191 §5, §6): no receipt, no `check:ui:`
line, no label; `land:ready` reads none. The full walk runs once a night on a
hosted runner (`.github/workflows/ui-nightly.yml`, issue #12435): a broken
Floor, a failed assertion or an unreachable surface opens one `health-red`
issue per surface family, commented while it stays red and closed when it
walks green, and the run's `ui-nightly` artifact diffs every screen against
the previous night. A layout regression is found there and repaired forward.
What follows is how to LOOK at a change
when you want to — and happy-dom cannot do it for you: it has no layout engine
(no viewport, paint or stacking; `getBoundingClientRect()` is zeroes), so "the
card is in the document" passes with the card in a 24px-tall container.

**`bun run check:ui --surface=<ids>`** (#2580) owns its own Vite + headless
Chrome, signs in, walks the named runbook surfaces at all six viewports,
probes and runs axe, and fails on any broken Floor (`scripts/ui-gate/floors.ts`,
ADR 0132). A surface it could not reach prints `UNWALKED` and reds the run:
a coverage failure, not a pass. No diff picks the surfaces for you: name the
ones your change renders (the scoper is gone, ADR 0191 §6). Drive CDP by hand
only for what the lane does not cover, or to diagnose what it flagged.

**Six viewports per surface touched** (ADR 0101, ADR 0168), via `emulate`:
desktop `1440x900x2` (and `1440x900x1`, DPR 1 in the full Chromium, on a
card surface), phone `390x844x3,mobile,touch` and
`844x390x3,mobile,touch,landscape`, tablet `820x1180x2,mobile,touch` and
`1180x820x2,mobile,touch,landscape`.

**Measure, never eyeball.** A screenshot of a clipped row reads as "the cards
are there" — that is how the bug above shipped. Run the probe
(`scripts/ui-gate/probe.js`, the same file the lane injects) and report
`zero / occ / stranded / starved / small` per viewport plus
`list_console_messages {types:["error"]}`.

**Tooling:** the `chrome-devtools-mcp` plugin (CDP; the Claude-in-Chrome
extension does not work in Arc). Prefer `take_snapshot` (a11y tree + uids)
over screenshots for navigation; screenshots are evidence, not diagnosis.

**Gameplay checks use solo mode** — one user, both seats, viewer auto-switches
to whoever holds priority. Never a second tab for the opponent.

Procedure and the probe: `docs/guides/browser-verification.md`. Click
sequences (solo game from cold, the active-game blocker, Limited deck builder,
debug scenarios, storage keys): `docs/guides/ui-runbooks.md`.
