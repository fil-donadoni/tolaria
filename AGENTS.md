<!-- GENERATED FILE — DO NOT EDIT.
     Source: CLAUDE.md + .claude/rules/*.md
     Regenerate: bun run agents:build
     Guarded by: scripts/__tests__/agents-md-drift.test.ts
     Edit the source, never this file. -->

# AGENTS.md

Project instructions for **Codex** and **opencode**. Claude Code reads
`CLAUDE.md` and `.claude/rules/*.md` instead; this file is generated from
exactly those sources so all three harnesses act on the same rules.

Everything below the horizontal rule is the path-specific rule set. Claude
Code loads it lazily, per directory; Codex and opencode cannot, so it is
inlined here in full. The deeper reference material lives in
`convex/CLAUDE.md` and `src/CLAUDE.md` — read the one that covers the code
you are touching.

Each norm carries a `#NNN` / ADR ref holding its history: read it before
relitigating a rule.

## Project Overview

Tolaria is a Magic: The Gathering gameplay engine for study and
experimentation: rules correctness, real-time reactivity between two clients,
an extensible engine over a working subset of cards. Not commercial.

Architecture, stack, commands and file map: `docs/PROJECT.md` (§ 3, § 5, § 2,
§ 13).

## Architecture

The Game Rules Engine (GRE, `convex/gre/`) runs server-side inside Convex
mutations. It is pure and deterministic (seeded PRNG: `rngSeed`/`rngCounter`).

- **State is saved only at stable points** (awaiting human input).
- **Auth**: every query/mutation on user-owned data goes through
  `getCurrentUser(ctx)` / `getCurrentUserId(ctx)` (`convex/auth.ts`).

### Player identity in games

`players[].id` is an opaque string, the GRE's `controllerId`/`ownerId`:
`Id<"users">` in 2-player, `${userId}-p1` / `${userId}-p2` in solo. That is why
the schema keeps `v.string()` and not `Id<"users">`. Game mutations derive id
and nickname from `ctx.auth`, so a client cannot spoof a seat.

### Data model

- `gameStates` is one row per game, patched in place; `saveGameState` is its
  sole writer. Libraries live in `gameLibraries` (ADR 0179). `gameTicks` is the
  small wake-up row clients subscribe to instead of the fat one.
- There is no event log and no undo history: the snapshot is the source of
  truth.
- **A Convex data change owes an I/O analysis** (ADR 0188,
  `docs/agents/convex-io.md`): a read bills the whole document.
- Before Convex function or schema code, read
  `convex/_generated/ai/guidelines.md`: it overrides training data.

## Key boundary — authority, not imports

The frontend MAY import pure engine modules from `convex/gre/` and
`convex/limited/` (ADR 0074). What it never has is **authority**: every real
move goes through a public `convex/game.ts` mutation, re-validated server-side.

## Card Definition System

Cards are **data**. A one-shot effect is an **Effect Script**
(`effects: EffectOp[]`, ADR 0045/0046); imperative `resolve()` is for
protocol-like cards only (Word of Command, Camouflage).

`convex/cards/mechanicsRegistry.ts` is the sole authority on keyword and Op
names. A mechanic it does not list: stop and open an issue, never invent a name.

## Code Organization

- **One component per file**; growing logic moves to named functions or files.
- **Types are centralized**: `convex/` is the source of truth
  (`cards/types.ts`, `gre/types.ts`, `gre/state.ts`), `src/types/` re-exports;
  no local types in components.
- **Constants and helpers are shared** from `convex/gre/constants.ts`
  (`LAND_SUBTYPE_MANA`, `isCreature`, …): no local copies.

## Collaboration Mode

**Autonomous**: Claude implements, tests and validates end-to-end; the owner
sets features and strategy. Ask only on a significant architecture choice or a
genuine CR ambiguity that affects behavior.

**Asking the owner** (issue #10864): the picture FIRST, in plain words —
finding, options, recommendation — then a short question; no data in the dialog.

### Subagent model routing (cost)

`model: sonnet` for read-only or mechanical work (locate, map, survey,
research); the session tier only for genuinely hard work.

### Shell commands

The shell is zsh: an unquoted `$CMD` does not split. Build a multi-token
command as an array, `CMD=(tool --a 1)` + `"${CMD[@]}"`.

## Automated Development Workflow

### Skills

Intake converges on `/grill` → `/to-prd` → `/to-tickets` → issues labelled
`ready-for-agent`; `/next-ticket` drains that queue, one issue per session
(ADR 0110). Only the owner starts `/next-ticket`, `/new-set` (set rollout),
`/audit-tracker` (stale roll-up), `/profile-census` and `/retro`: suggest them.

Workflow skills are versioned in `.claude/skills/`, never at user level. A rule
that can be checked by a script belongs in a gated script, not in prose.

### Development cycle

1. **Rules** — `/rules-check` before a mechanic; agree with the owner what to
   implement now and what to defer.
2. **Test first, and seen failing**, then `bun run proof` on each new test. A
   diff of only `convex/cards/sets/**` on exercised Ops owes no test.
3. **Every surface**: a mechanic correct in the GRE can be dead in the UI or
   never played by the Bot (`convex/CLAUDE.md` § Frontend wiring analysis,
   § Bot reachability analysis).
4. **Lowering** (ADR 0189): a new state field or stack-object key is lowered to
   the Scenario Spec in the SAME PR, or `inert` with the reason.
5. **Docs follow the change** (`docs/agents/docs-follow-the-change.md`): update
   every doc naming what the diff moves, in the SAME PR; numbers only in
   `docs/research/`, dated by sha.
6. **Validate** — targeted `bunx vitest run <paths touched>` green;
   `bun run base:drift --rebase` before the review (issue #6647).
   **No `bun run test:blade` for now**: it validates no issue and blocks none
   until issue #13714 lands (`/bot-change` § Gate).
7. **Hand off** — a SHORT PR, `bun run land:ready <PR#>`, then
   `bun run gate:wait <PR#>`; a red gate on your head is yours to repair.

### The pipeline (ADR 0191)

How it works: `docs/guides/github-pipeline.md`; why:
`docs/agents/quality-gates.md`.

- **Only a Blocking Break stops a merge**: the app does not compile or deploy,
  a user cannot log in or reach the board, a game hangs. Everything else is
  found by Scheduled Health after the merge and repaired forward: no revert, no
  bisect, and never silence a test to close a `health-red` issue.
- A test already red on the base does not count against a PR, unless its body
  declares `Repairs: <test>`.
- Mergify merges, in batches; never merge by hand. A PR touching `.github/` or
  `.mergify.yml` waits for the owner (`merge:manual`).
- **Derived state** (the lockfile header, `data/catalogue/*`) never rides a PR.
- The full suite (`bun run test`) is Scheduled Health's and is blocked in issue
  worktrees. **Exit 77 = infrastructure, nothing ran**: re-issue the command.
- A Bot/AI test is named `*.bot.test.ts`; a wall-clock assert goes in
  `*.perf.test.ts`.
- Pipeline jobs run on GitHub-hosted runners. The owner's machines run agent
  passes and keep their own checkouts in sync, nothing else.

**The shared checkout is read-only**: every authored file, even one markdown
line, goes through a worktree. Docs-only: `bun run wt:docs <slug>` → write →
`bun run docs:ship`; else `bun run wt:new <N>`. `216 files failed, 0 tests
failed` = a worktree missing `bun run worktree:init`, not a red baseline.

**Branches are configuration**: `tolaria.config.json` names **base** (PRs
target it) and **release** (production); never write an `origin/<name>` literal.

## Rules Implementation Process

Cross-reference the Comprehensive Rules (CR) before coding. The vendored text
is the only source (ADR 0098): `bun run cr 605.1a`, `bun run cr grep
"<keyword>"`. **Never cite a rule number you have not printed.**

Every `CR` line you add or edit owes a ledger entry (ADR 0133): after the final
formatting, `bun run cr:ledger confirm <file>:<line>`, one line per call.
Derivation: `docs/agents/gre-guards.md` § CR citation linting.

## Out of Scope

- **Ante & subgames** (ADR 0010); 3+ player games.
- The layer system, replacement effects and APNAP choice triggers are shipped
  and in scope. Flag a capability you find unbuilt.

## Agent skills

- **Issue tracker**: GitHub Issues via `gh` (`docs/agents/issue-tracker.md`).
  In agent output **qualify every ref: `issue #NNN` / `PR #NNN`.**
- **Every new issue you file is stamped**: `area:*` + a type, never a Priority
  (`docs/agents/triage-labels.md`).
- **Findings drawer**: what you noticed but were not asked to fix goes in
  `docs/findings/` (format: its `README.md`), not in an issue.
- **Domain docs**: `GLOSSARY.md` + `docs/adr/`; `docs/adr/README.md` is the
  index, and **every new ADR adds its row** in the same change.
- **How do I run this?** `docs/guides/README.md`.

---

# Path-specific rules (inlined)

## Rules

<!-- source: .claude/rules/bot-development.md -->

# Bot Development Rules

Read `/bot-change` first (full seam map + doctrine).

- Every behaviour change ships a `must` blade entry in the same PR
  (`convex/gre/ai/blade/`) — a discriminating pair when the fix is a
  preference. Don't debug via self-play.
- Fix the class, never the card — no card names in identifiers, no
  per-card registries (ADR 0102).
- **A blunder is a Verdict, not a root rule** (ADR 0124 §5, issue #3399):
  Verdicts → fit → report. `RootDecisionMechanism` is FROZEN behind
  `ROOT_RULE_ALLOWLIST` (`gre/ai/decisionTelemetry.ts`): a new member needs the
  identical-vector proof (both candidates, ONE feature vector, EVERY term);
  retiring one needs BOTH `flipped` = 0 on the corpus AND `must` green under
  `BLADE_VARIANT=no-rule:<mechanism>`; its blade entries stay.
- Strength number = Held-out Agreement (PRD issue #3980): a claim owes its
  delta + green `must`. Ladder = unowed experiment (ADR 0138), by hand, large
  claim only, never to explain WHY a decision happened.
- A new `EvalTerms` key needs its row in `src/lib/ai/eval-term-labels.ts`, the
  ONE table the DecisionTrace names its terms from
  (`Record<keyof EvalTerms, …>`: `tsc` reds on a missing row; #2686's
  `manaDevelopment` was invisible in both).
- Determinism: fixed `iterations`, never wall-clock (`timeMs`).

## Rules

<!-- source: .claude/rules/chrome-debug.md -->

# Browser Verification Rules — index

No PR owes a browser walk (ADR 0191 §5, §6). `bun run check:ui --surface=<ids>`
is a tool for when you want to SEE a change: happy-dom has no layout. Measure,
never eyeball. Gameplay checks use solo mode, one user in both seats.

## Rules

<!-- source: .claude/rules/frontend-components.md -->

# Frontend Component Rules

- **ONE component per file**; visual state computation goes in named functions
  or dedicated files.
- `useGameContext()` for shared game state — never prop-drill GameState.
- **Catalogue first**: `docs/guides/design-system-catalogue.md`.
- **All UI text MUST be in English.**

## Rules

<!-- source: .claude/rules/gre-development.md -->

# GRE Development Rules — index

- A new card's effect is an **Effect Script by default** (ADR 0045); a missing
  Op is an issue, not a reason for `resolve()`.
- A mechanic is implemented WHOLE: every subrule of its CR section, on every
  surface (GRE, mutation, projection, UI, Bot, serialization, lowering).
- Print the rule, never recall it (`bun run cr <id>`); every mechanic cites it.
- Engine identifiers name the MECHANIC, never the card (issue #1917).
- A test you have never seen fail is not evidence (`bun run proof`). SURFACE
  assertions go through `projectPublicState` / `buildTriggerStateView`.
