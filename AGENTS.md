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

Terse by design: each norm carries a `#NNN` / ADR ref holding its history —
read it before relitigating a rule.

## Project Overview

Tolaria: MTG (Magic: The Gathering) gameplay engine for study and
experimentation — rules correctness, real-time reactivity between two clients.
Not commercial: extensible engine, working subset of cards.

Stack, toolchain, commands, file map are not resident (nothing needed before
opening a file, `docs/agents/context-residency-audit.md`): `docs/PROJECT.md`
§ 2 Stack & toolchain / Comandi essenziali, § 7.3 Struttura del frontend,
§ 13 Mappa rapida dei file.

## Architecture

```
Client React (P1) ──┐
                    ├── Convex (game state) ── GRE (Game Rules Engine)
Client React (P2) ──┘
```

Gameplay domain separate from surrounding features (matchmaking, profiles,
collections).

### Game Rules Engine (GRE)

Runs **server-side** in Convex mutations; the client never validates rules, it
only views state. **Authoritative** (every move validated server-side before
applying), **deterministic** (seeded PRNG `rngSeed`/`rngCounter`, no event
log), **isolated** (rules independent of transport).

### Authentication

`@convex-dev/auth` Password provider (email + password + nickname). Every
query/mutation on user-owned data uses `getCurrentUser(ctx)` /
`getCurrentUserId(ctx)` (`convex/auth.ts`). `<AuthGate>` at router root: every
route requires login. Email verification off in development.

### Player identity in games

`players[].id`: opaque string handle, the GRE's `controllerId`/`ownerId`;
2-player = `Id<"users">`, solo = `${userId}-p1` / `${userId}-p2`. Schema keeps
`v.string()` — do NOT type it `Id<"users">`. Game mutations derive id and
nickname from `ctx.auth`; clients cannot spoof identity.

### Data model

- `gameStates` — **one row per game, patched in place** by `saveGameState`
  (sole writer): compacted snapshot + `seq`. No undo history. Libraries:
  `gameLibraries` (ADR 0179).
- `gameTicks` — ~150-byte wake-up row per `gameStates` save, so subscribers
  skip the fat row.
- **A Convex data change owes an I/O analysis** (ADR 0188,
  `docs/agents/convex-io.md`): a read bills the whole document.
- **No event log.** `game_events` was designed, never built; the snapshot is
  the source of truth (`docs/PROJECT.md` § Data model).

User decks: `userDecks` (by `userId`); presets: `convex/deckPresets.ts`
(`api.decks.list`). State saved **only at stable points** (awaiting human
input).

### Action flow

```
1. Client sends action → Convex mutation
2. GRE validates → applies in memory → generates internal events
3. Trigger scan → triggers go to stack (never auto-resolve)
4. SBAs applied (automatic, no priority)
5. Stable state → patch `gameStates` + its `gameTicks` companion → clients react
```

### Stack, priority, turn structure

Stack resolves one item at a time, top-down; after each resolution priority
restarts from the active player; both must pass consecutively to proceed.
No priority timeout; vs-AI Bot server deadline: `convex/botDeadline.ts`.
BEGINNING (untap/upkeep/draw) → PRECOMBAT_MAIN → COMBAT (5 substeps) →
POSTCOMBAT_MAIN → ENDING. Untap, cleanup automatic (no priority).

## Key boundary — authority, not imports

**ADR 0074**: the frontend MAY import pure engine modules from `convex/gre/`,
`convex/limited/` (client Brain, Draft Lab); it never has **authority** — no
client-side engine run yields persisted or trusted state; every real move goes
through a public `convex/game.ts` mutation, re-validated server-side.

## Card Definition System

Cards are **data**, not imperative code. Three levels:

1. **Pure data** — vanilla creatures, basic lands
2. **Declarative** — triggered/activated/static abilities as templates;
   one-shot effects as an **Effect Script** (`effects: EffectOp[]`, ADR 0045),
   the mandatory DSL-first default
3. **Imperative `resolve()`** — protocol-like cards only (Word of Command,
   Camouflage), never the default

**Effect Script DSL** (ADR 0045/0046): ordered `EffectOp[]` (`dealDamage`,
`draw`, `destroy`, `choice`, …) + four frozen constructs (`bind`, `ref`, `if`,
`forEach`), run by `convex/gre/effects/interpreter.ts`. **Mechanics Registry**
(`convex/cards/mechanicsRegistry.ts`) = sole authority on keyword and Op names
(CI-enforced); uncensused mechanic → stop and open an issue, never invent a
name. Per-Op testing, `resolve()` justification: `gre-development.md`
§ DSL-first authoring.

Key types: `convex/cards/types.ts` (`CardDefinition`, `ActivatedAbility`,
`ManaCost`, `SpellContext`, `TargetRequirement`, `EffectOp`). SBAs are global
rules in `sba.ts`; cards declare only `sbaMods` exceptions.

## Code Organization

- **One component per file**; no inline/helper components beside the parent.
- **Extract, don't inline**: growing logic → named functions/files.
- **Types centralized**: `convex/` is the source of truth (`cards/types.ts`,
  `gre/types.ts`, `gre/state.ts`); `src/types/` re-exports; no local types in
  components.
- **Constants/helpers shared**: `LAND_SUBTYPE_MANA`, `PERMANENT_TYPES`,
  `isCreature`, `isLand`, … in `convex/gre/constants.ts` — no local copies.

## Collaboration Mode

**Autonomous**: Claude implements, tests, validates end-to-end; user sets
features and strategy. Ask only on significant architecture choices or genuine
CR ambiguity affecting behavior.

**Asking the owner** (issue #10864): the picture FIRST, in plain words —
finding, options, recommendation — then a short question; no data in the dialog.

### Subagent model routing (cost)

- **`model: sonnet` for read-only/mechanical work** (locate, map, survey,
  research); session tier only for genuinely hard work.
- Cavecrew: `caveman:cavecrew-investigator` / `-builder` / `-reviewer`, always
  `model: sonnet`.

### Shell commands

**A multi-token command is a shell ARRAY, never a quoted string**:
`"$CMD"` with `CMD="tool --a 1"` runs a file named `tool --a 1`; use
`CMD=(tool --a 1)` + `"${CMD[@]}"`, wrappers (`/usr/bin/time`, `env`, `xargs`)
included.

## Automated Development Workflow

### Skills

Intake converges on `/grill` → `/to-prd` → `/to-tickets` → issues labelled
`ready-for-agent`; **`/next-ticket` drains that queue one issue per session**
(ADR 0110, single-session pipeline). Pick by where work comes FROM:

- `/next-ticket` (drain queue): ONE issue, pick → worktree → implement →
  review → hand off → gate
- `/new-card` (one card): compile state decides artefacts (`ready`) /
  mechanic / rule / hand tail
- `/new-set` (set rollout): compile-first scope, ranked Grammar Gap tickets,
  residue, umbrella PRD
- `/create-ticket` (observed bug/enhancement): explore, draft one
  agent-readable issue, post after confirmation
- `/audit-tracker <N>` (stale roll-up): re-verify gaps vs HEAD, slice
  survivors, retire tracker
- `/rules-check` (before any mechanic): CR text + implementation status
- `/gre-test` (GRE logic): vitest tests per project patterns
- `/new-op` (missing DSL verb): all eight Op sites (+ emitting Grammar Rule) +
  permanent test
- `/grammar-rule` (one Grammar Cluster): rules + golden fixture per form →
  recompile → `ready` delta → graduation
- `/bot-change` (any play/draft Bot change): maps AI subsystem, walks seams,
  enforces verification doctrine
- `/profile-census` (Card Profiles): unreviewed seed rows + residue
- `/retro` (owner only, after a session): proposes ranked environment
  changes — checks, pointers, deletions — never a new resident line

**Workflow skills are versioned here** (`.claude/skills/…`): branch + PR +
gate (`project-skills.test.ts` guards drift to the user-level dir). A rule that
CAN be enforced mechanically belongs in a gated script; prose is for judgment,
not invariants.

### Development cycle

1. **Discuss** — user describes the feature/rule
2. **Verify rules** — `/rules-check`: CR text + current status
3. **Plan** — scope: implement now vs defer
4. **Implement** — DSL-first (§ Card Definition System)
5. **Test** — **first, and seen failing**; then `bun run proof` on each new
   test (a mutation run, used as a tool: no receipt). A diff of only
   `convex/cards/sets/**` on exercised Ops owes no test (a test there =
   unexercised Op → `/new-op`). `resolve()` cards and new Ops owe ALL layers
   (GRE unit, game.ts integration, frontend utils, wire format) + one
   full-path GRE → game.ts → UI test. **Frontend wiring not optional**
   (`gre-development.md` § Frontend wiring analysis, § Proof-of-failure).
6. **Validate** — targeted `bunx vitest run <paths touched>` green, `tsc`
   green locally (`land:ready` runs it), review. No UI walk, no receipt of
   any kind, no preset scenario (`seed:scenario` stays a manual command).
7. **Bot reachability** — Bot must PLAY it (`gre-development.md` § Bot
   reachability)
8. **Lowering** (ADR 0189): a new state field or stack-object key is lowered
   to the Scenario Spec in the SAME PR (or `inert`, with the reason), never
   parked behind an issue; PR line `Lowering: …`.
9. **Docs follow the change** (`docs/agents/docs-follow-the-change.md`): a
   diff moving a default, knob, count, metric or workflow step updates every
   doc naming it in the SAME PR; PR line `Docs: <files>` / `Docs: none
(<why>)`; numbers only in `docs/research/`, dated by sha.
10. **Hand off, then wait for the gate** — a SHORT PR, `bun run land:ready
<PR#>`, `bun run gate:wait <PR#>`; a red gate on your head is yours to
    repair before the batch forms.

### The pipeline (ADR 0191, in effect since the cut, issue #12433)

Jobs, numbers, rollback: `docs/agents/quality-gates.md`,
`docs/guides/github-pipeline.md`.

- **Only a Blocking Break stops a merge**: the app does not compile or
  deploy, a user cannot log in or reach the board, a game hangs. Everything
  else — one card crashing its own game, a layout regression, a ratchet, a
  census, a Bot preference — is found AFTER the merge and repaired forward.
  The base may be red for hours.
- **Iterating**: targeted only, `bunx vitest run <path>`; formatting automatic.
- **The Batch Gate** (`.github/workflows/gate.yml`; `bun run batch:gate
--plan` prints what a diff owes): on every PR head and on every Mergify
  batch, in parallel — `tsc` on product code and the admitted guards, the
  tests ONE import hop from the diff plus the lane sentinels, an engine smoke,
  and — only when the diff touches the Bot — refit, re-recorded pins and the
  reached Bot tests under their budget. The browser smoke (log in, start a
  match, one move, the Bot answers) runs on the batch only. `gate` is the one
  required check.
- **A test already red on the base does not count against a PR**, unless its
  body declares `Repairs: <test>` — then that test must pass.
- **Mergify merges in batches** (≤ 10 PRs, 5 min fill wait). A red batch is
  split until the culprit is alone: it is labelled `land-failed`, a repair
  pick (`/next-ticket`'s `land-failures.md`). A PR touching `.github/` or
  `.mergify.yml` never enters the queue: the owner merges it
  (`merge:manual`).
- **Scheduled Health** (`scheduled-health.yml`): every three hours, only
  when the base moved, after a refit — the full suite. **It reports, never
  blocks**: one issue per failure family (`health-red`, `ready-for-agent`,
  P0), a `still red` comment while it persists, closed when green. No hold
  in `queue:plan` or the dispatcher, no revert, no bisect. Never silence a
  test to close one.
- **Derived state** (the lockfile header, `data/catalogue/*`) never rides a
  PR: `land:ready` puts it back, the gate regenerates it in its own tree, and
  ONE commit regenerates it on the base after each batch (ADR 0157 as
  amended).
- **Every pipeline job runs on a GitHub-hosted runner.** The owner's
  machines run agent passes and keep their own checkouts in sync, nothing
  else (structure guard, rule `pipeline-hosted`).
- **Release** is unchanged until issue #12434: `bun run release`
  (`release.yml`).
- **`bun run test` = `test:app` → `test:bot` → `test:blade`** — Scheduled
  Health's, **blocked in issue worktrees** (exit 1). **New bot/AI test →
  `*.bot.test.ts`** (`bot-suite-boundary.test.ts`). Wall-clock asserts →
  `*.perf.test.ts` (`test:perf`, never gated, #3123).
- **Worker caps, no admission** (`scripts/gate.ts`): heavy = `bun run test`,
  `test:app`, `test:bot` → `min(ncpu - 1, 4)` workers; light = `bunx vitest
run`, `batch:gate` → vitest ≤ 2 workers (`TOLARIA_VITEST_WORKERS`). **Exit
  77 = INFRA, nothing ran, never a red** (re-issue).
- **Claims are labels**: `in-progress` + assignee. The AFK dispatcher admits
  by queue depth (`afkDispatch.*`, issue #6988).

**Worktree isolation — shared checkout is read-only.** Every authored file →
worktree, **even one markdown line**. Docs-only: `bun run wt:docs <slug>` →
write → `bun run docs:ship`; else `bun run wt:new <N>` (`quality-gates.md`
§ Worktree isolation). **Fresh worktree needs `bun run worktree:init`** —
`216 files failed, 0 tests failed` = missing bootstrap, not red baseline.

**Branches are configuration**: `tolaria.config.json` names **base** (PRs
target it, the queue merges into it) and **release** (production); only
`lib/branches.ts`, `deny-guard.sh`, `gate-run.sh` read it; an
`origin/<name>` literal elsewhere reds `branches.test.ts`.

**Rebase first, verify after** (issue #6647): `bun run base:drift --rebase`
before the review or any verification beyond targeted tests.

## Rules Implementation Process

Always cross-reference the CR. Before coding, discuss uncovered details
(edge cases, interactions, timing); decide implement-now vs defer together.

**The CR is vendored, the only source** (ADR 0098):
`data/cr/comprehensive-rules.txt` via `bun run cr 605.1a` /
`bun run cr grep "<keyword>"` — offline, exact, never a fetched mirror.

**Never cite a rule number you have not printed.** `bun run cr:lint`
(`check:guards`) reds on an id resolving to nothing and on a
`CR 701.N`/`702.N` line naming a keyword other than its section title.

**Every `CR` line you add or edit owes a ledger entry** (ADR 0133): `cr:lint`
reds on one missing from `data/cr/citations-ledger.json`, naming the fix — read
the printed rule, `bun run cr:ledger confirm <file>:<line>`, ONE line per call,
`<line>` = the id's line, wrapped citation read whole (#2514). Wrong id: fix
its line, then confirm. `cr:check` / `cr:sync` track a newer document, outside
`check:all` (offline by contract). Derivation: `docs/agents/gre-guards.md`
§ CR citation linting.

## Implemented engine capabilities

Once deferred, now **shipped** — not out of scope. Unbuilt? Flag explicitly
(rare).

- **Layer system** (`gre/layers.ts`, CR 611/613): P/T (7a–7e), color (5),
  type add (4), ability grant/removal (6), control (2), text-changing (3).
  Continuous statics (anthems, ability-stripping) are data:
  `staticEffects[]` with `applies`.
- **Replacement effects** (`gre/replacements.ts`)
- **Complex/choice triggers**, simultaneous-trigger APNAP ordering (CR 603.3b)
- **Effect Script DSL** + Mechanics Registry (ADR 0045/0046) — mandatory
  authoring default

## Out of Scope

- **Ante & subgames** (ADR 0010)

## Agent skills

- **Guides**: `docs/guides/` = "how do I RUN this?" (index
  `docs/guides/README.md`), on demand.
- **Issue tracker**: GitHub Issues via `gh` (`docs/agents/issue-tracker.md`).
  In agent output and artifacts **qualify every ref: `issue #NNN` /
  `PR #NNN`.**
- **Findings drawer**: `docs/findings/` = what a subagent noticed but was not
  asked to fix; draft, never an issue (the dispatcher drains the queue, never fills
  it). `bun run findings`; format `docs/findings/README.md`.
- **Triage labels**: five canonical roles + model-routing labels
  (`docs/agents/triage-labels.md`).
- **Every issue you file is stamped**: `area:*` + a type always, `## Band`
  only with no prioritised parent (`triage-labels.md` § Every new issue).
- **Domain docs**: `GLOSSARY.md` + `docs/adr/`. ADRs not auto-loaded:
  `docs/adr/README.md` is the index; **every new ADR MUST add its index row** in
  the same change.

Convex: **always read `convex/_generated/ai/guidelines.md` first** (overrides
training data). Skills: `npx convex ai-files install`.

---

# Path-specific rules (inlined)

## Rules

<!-- source: .claude/rules/bot-development.md -->

# Bot Development Rules

You are in the Bot — read `/bot-change` first (full seam map + doctrine).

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
- Tests are `*.bot.test.ts` (`bot-suite-boundary.test.ts`).
- A new `EvalTerms` key needs its row in `src/lib/ai/eval-term-labels.ts`, the
  ONE table the DecisionTrace line and legend render from
  (`Record<keyof EvalTerms, …>`: `tsc` reds on a missing row; #2686's
  `manaDevelopment` was invisible in both).
- Determinism: fixed `iterations`, never wall-clock (`timeMs`).
- A NEW CARD owes a Bot reachability walk even with no bot path in its diff
  (`gre-development.md` § Bot reachability).

## Browser Verification Rules

<!-- source: .claude/rules/chrome-debug.md -->

**No PR owes a browser walk** (ADR 0191 §5, §6): no `check:ui` receipt, no
scope line, no label. The full walk runs once a night (`ui-nightly.yml`):
one `health-red` issue per surface family with a broken Floor, and a visual
diff against the previous night. A layout regression is found there, after
the merge, and repaired forward. The Batch Gate's browser smoke (log in,
start a match, one move, the Bot answers) is the only browser check a merge
waits on, and it runs on the batch, not in a session.

**`bun run check:ui` is a tool, run by hand** when you want to SEE a change
(`--surface=<ids>` for the ones you touched): own Vite + headless Chrome,
signs in, walks the runbook surfaces at six viewports (ADR 0101/0168), probes,
runs axe. happy-dom has no layout: "the card is in the document" passes while
the card sits in a 24px-tall container.

**Measure, never eyeball** — a screenshot of a clipped row reads as "the cards
are there".

**Gameplay checks use solo mode** — one user, both seats; never a second tab
for the opponent.

## Frontend Component Rules

<!-- source: .claude/rules/frontend-components.md -->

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

## GRE Development Rules

<!-- source: .claude/rules/gre-development.md -->

When modifying `convex/gre/` or `convex/cards/`.

### Rules compliance

CR-compliance is the default — never ask whether to follow it. **Print the
rule, never recall it** (`bun run cr <id>`, ADR 0098). Every mechanic cites its
CR section in a comment saying `CR ` (a wrap is read whole, #2514). Flag any
deviation explicitly.

### DSL-first authoring (ADR 0045)

A new card's effect is an **Effect Script by default** (`effects: EffectOp[]`).
`resolve()` / `resolveSteps` / `effect` are for protocol-like cards only, with
an explicit `// protocol card: <why>` + a PR note. **A missing Op is not a
justification** — stop and open an issue. Consult
`convex/cards/mechanicsRegistry.ts` first: sole name authority for keywords
and Ops.

- **Guard A — keyword-must-be-implemented (#962).** A shipped card's
  `staticAbilities[]` must resolve to a registry row with `status: "implemented"`,
  or carry a `KEYWORD_ALLOWLIST` row with a real open issue.
- **Guard B — documented-divergence-needs-issue (#962/#1900).** Every
  confession marker under `convex/cards/sets/**` carries `tracked-by: #NNN` or
  an out-of-scope note. Guard B polices markers, never licenses them: default
  is no marker — implement the clause.
- **Guard C — compiler round-trip (#2701).** A card compiles back to its own
  definition, or carries `compiler-gap: <fragment> (#issue)` above its anchor.
- **A MECHANIC is implemented WHOLE**, never partially shipped behind a marker:
  every subrule of its CR section, on every surface.
- **Per-Op test regime.** A DSL card on already-exercised Ops needs no
  hand-written test (static sweep + generated smoke test cover it). A card
  introducing a **new Op** earns that Op its permanent test.

### Testing requirement

Tests in `convex/gre/__tests__/`, each naming its CR section.

### Proof-of-failure (mandatory for every new guarding test)

**A test you have never seen fail is not evidence.** Write it first and see
it fail; then `bun run proof` breaks the code, sees red and reverts — a tool,
run on every test meant to catch something (ADR 0191 §5: no receipt is owed). SURFACE assertions traverse
`projectPublicState` / `buildTriggerStateView`; a hand-built view does not
count.

### Card testing convention (resolve() cards and new Ops)

Colour-split per-set test files (ADR 0043); shared fixtures from
`convex/cards/__tests__/setup.helper.ts`, never duplicated. **Every per-card test MUST
call something** — asserting definition fields is the definition written twice.

**Wire format test** mandatory for `staticEffects[]` and any
`activatedAbilities[]` outcome visible on the board: the projection strips fat
fields, so a GRE-only test passes while the client breaks silently.

### End-to-end targeting test (mandatory for new target types)

A new `TargetRequirement.type` is tested at GRE, backend and all three frontend
sites. **Every feature crossing GRE → game.ts → UI needs at least one full-path
integration test.**

### Frontend wiring analysis (mandatory for EVERY new card/mechanic)

GRE-correct can be UI-dead: the client sees only view reducers, and any can
silently drop a field — the most common recurring bug class. **Walk the
reducers before done**: `projectPublicState`, `buildTriggerStateView`,
`getStackAbilities`, `matchesTargetRequirement` / `TARGET_LABEL`.

### Bot reachability analysis (mandatory for EVERY new card/mechanic)

GRE-correct can be a card the **Bot never plays**, and nothing catches it for a
new card (censuses cover valuation only; the `blade` receipt fires on
`BOT_GLOBS`, never `cards/sets/**`). **Walk three seams**: `enumerateMoves`
(reachable?), the choice surface (can it answer?), `OP_VALUERS` +
`OP_BENEFICENCE` (does it want to? — sign fails open to neutral). Declare the
outcome in the PR: a `must` blade entry, or one line
naming the covering seam. Walk: `docs/guides/bot-reachability.md`. **Ignored
and frozen are both unshipped.**

### Exhaustive target-type matching

Code switching on `TargetRequirement.type` uses an exhaustive helper or lists
every union member. New value: grep and update every consumer.

### Serialization requirement

Every optional `GameState` field goes in `PERSISTED_OPTIONAL_KEYS` or
`TRANSIENT_KEYS` (`serialize.ts`); the drift guard fails otherwise. Every
optional `CardInstanceState` field owes ONE row in `CARD_FIELD_LIFECYCLE`
(`gre/state/cardFieldLifecycle.ts`, issue #4453) — `codec` + `reset` scopes —
and no hand-written compact/expand or reset-ladder branch except a `custom`
row's declared pair; `check:ts` reds without the row.

**Every new state field or stack-object key is LOWERED in the same PR** (ADR
0189): its row in `gre/loweringDispositions.ts` is `lowered` or `inert` with a
reason. A new row parked behind an issue reds `check:lowering-ratchet`; a
`lowered` one that does not come back reds `loweringRoundTrip.test.ts`.

### Naming — the mechanic, never the card (issue #1917)

Engine identifiers name the MECHANIC: `playerAttackRequirements`, never
`islandSanctuaryProtection`. Generic NAME from card #1, always (a mechanical
rename); generic SHAPE waits for card #2 to show the axis of variation.
Enforced by `convex/cards/__tests__/engineIdentifierNames.test.ts` (issue
#1918) over `gre/state.ts`, `cards/types.ts`, Op names. Derivation:
`docs/agents/gre-guards.md` § No card name in an engine identifier.

### Code patterns

Pure functions, no async. Card definitions are DATA. Types, constants: never
local copies (CLAUDE.md § Code Organization). Mana abilities use
`useStack: false` (CR 605.3b).

### Primitive reuse (mandatory)

Before adding a `SpellContext` primitive: decompose into existing ones,
generalize rather than add, keep it orthogonal (never card-shaped), prefer
composition over behaviour-changing flags. Still needed? Flag it in the PR.

### Card definition checklist

Mana cost against Scryfall; keywords via the Mechanics Registry;
`targetRequirement` for targeted spells. **One Oracle
line = ONE `triggerDescriptors[]` entry** (CR 603.2, ADR 0182).
**Token/emblem art is mandatory setup** (CR 114/111) — a missing image renders
a placeholder silently.
