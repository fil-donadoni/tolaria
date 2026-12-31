<!-- GENERATED FILE — DO NOT EDIT.
     Source: src/CLAUDE.md
     Regenerate: bun run agents:build
     Guarded by: scripts/__tests__/agents-md-drift.test.ts
     Edit the source, never this file. -->

# Frontend & browser-verification rules

Loaded on demand, not in every session.

## Components

- **ONE component per file**; visual state computation goes in named functions
  or dedicated files.
- `useGameContext()` for shared game state — never prop-drill GameState.
- **Catalogue first**: `docs/guides/design-system-catalogue.md`.
- **All UI text MUST be in English.**
- **An approved prototype is the visual contract**: the real screen looks
  exactly like it. Carry its classes over, compare side by side before the PR:
  `.claude/skills/prototype/UI.md` § 7.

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

## Handled errors

**A `catch` that hides a failure reports it**: `reportHandledError(cause,
"<source>")` (`src/lib/diagnostics/handled-errors.ts`, issue #15354), or
`reportFromWorker` inside a Worker, whose bundle must not hold the Sentry SDK.
A Convex call is already reported by the client, and one error object is sent
once. Silent on purpose: a capability probe (storage, clipboard, an optional
browser API), text a person is typing, an engine legality probe, and the guard
around monitoring itself.

## Measure → state hooks

**Every `ResizeObserver` is built through `createGuardedResizeObserver`**
(`src/lib/diagnostics/guardedResizeObserver.ts`, issue #13557). It is the
layout-loop circuit breaker: an observed element that keeps returning to sizes
it had within the last second is a feedback loop. The observer then
disconnects, logs a `[layout-loop]` console warning and sends one Sentry
`layout loop: <source>` message. Three such loops reached production before it
(issue #9101, issue #10466, issue #13551), and happy-dom cannot show one. A
`[layout-loop]` line in the console, or that message in Sentry, means a hook
feeds its own measurement: fix the layout, never raise the threshold.
