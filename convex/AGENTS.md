<!-- GENERATED FILE — DO NOT EDIT.
     Source: convex/CLAUDE.md
     Regenerate: bun run agents:build
     Guarded by: scripts/__tests__/agents-md-drift.test.ts
     Edit the source, never this file. -->

# Engine & card authoring rules

Loaded **on demand** — this file enters context the first time a session reads
a file under `convex/`, and costs nothing to a session that never does. The
resident index is `.claude/rules/gre-development.md`; this is the full text it
points at, and every `§` anchor cited from the codebase resolves here.

## Rules compliance

- **CR-compliance is the default — never ask whether to follow the CR.**
  Implement exactly what the CR specifies; question only genuine ambiguity,
  intentional simplification, or choices the CR doesn't dictate. Verify with
  `/rules-check` first.
- **Print the rule, never recall it** (ADR 0098): `bun run cr <id>` /
  `bun run cr grep` on the vendored text (root `CLAUDE.md` § Rules
  Implementation Process). `cr:lint` (`check:guards`, #2429) reds an id that
  resolves to nothing and reads a citation wrapped across comment lines whole
  (#2514); a bare id on a line without `CR ` is the one shape it cannot see.
  Resolving proves only the id: the comment must still say what the printed
  rule says.
- Every mechanic MUST reference its CR section in code comments.
- Flag any deviation from CR explicitly — what's simplified and why.

## DSL-first authoring (ADR 0045)

**A new card's effect is an Effect Script by default** — `effects: EffectOp[]`
on `CardDefinition` / `ActivatedAbility` / `TriggeredAbility`, interpreted by
`convex/gre/effects/interpreter.ts` (four frozen constructs:
bind/ref/if/forEach). `resolve()` / `resolveSteps` / `effect` are reserved for
**protocol-like cards** (~10–15% of the pool) whose effect genuinely exceeds
the Op vocabulary.

- **`resolve()` requires an explicit justification** — a code comment
  (`// protocol card: <why>`) AND the PR description. A missing Op is NOT a
  justification — that is the stop-and-issue case, not the escape hatch.
- **Consult the Mechanics Registry first** (`convex/cards/mechanicsRegistry.ts`),
  the single name authority: keywords match a row's `name`/`bindingPattern`;
  Ops must be in `EFFECT_OP_REGISTRY` (`isRegisteredEffectOp`).
- **Stop-and-issue on an uncensused mechanic.** Never invent a name or paper
  over the gap with a card-shaped closure — open an issue, leave a tracked
  stub. The registry guard (`mechanicsRegistry.test.ts`) fails CI regardless.
- **Guard A — keyword-must-be-implemented (#962).** A shipped card's
  `staticAbilities[]` must resolve to a registry row with
  `status: "implemented"` — a `planned` keyword ships silently inert.
  Enforced catalogue-wide in `mechanicsRegistry.test.ts`. To satisfy: ship
  the mechanic first, or add a narrow `{ cardId, keyword, issue }` row to
  `KEYWORD_ALLOWLIST` with a real open issue (the allowlist empties out,
  never a standing hatch). History: `docs/agents/gre-guards.md`.
- **Guard B — documented-divergence-needs-issue (#962, widened #1900).**
  Every confession marker in `convex/cards/sets/**` (vocabulary:
  `Deferred`/`divergence`/`not implemented`/`TODO`/`simplif*`/`approximat*`/
  `not model(l)?ed`/`not enforced`/`deviat*`/`unimplemented`/`unbuilt`,
  matched anywhere in a `//` line, not only its first word) MUST carry a
  tracking ref (`tracked-by: #NNN`) or an "out of scope" note **on its own
  line, the next line, or an earlier same-paragraph line that is itself
  dispositioned**. `ADR NNNN` is provenance, never a ticket. A commented-out
  stub's own comment run is `check-stub-coverage.ts`'s domain, not this
  guard's. Enforced by `divergenceMarkers.test.ts`; scanner shared with the
  liveness sweep in `scripts/lib/divergence-markers.ts`. Derivation:
  `docs/agents/gre-guards.md`.
- **Guard C — round-trip-or-declare-the-gap (#2701, PRD #2693).** The gap the
  Oracle compiler introduced: a card whose hand-written definition is entirely
  correct and whose own Oracle text the grammar cannot read back into it.
  Nothing about it is broken — which is why it would accumulate invisibly,
  shrinking the gold standard the compiler is measured against. So a card does
  ONE of three things. (1) **Round-trips**: `roundTripCard`
  (`convex/oracle/gold.ts`, the single comparator, shared with the gold
  harness) — structural equality for a DSL card; for a closure card, producing
  a definition at all is enough here. (2) Carries
  **`// compiler-gap: <fragment> (#issue)`** in the comment paragraph directly
  above its `x = defineCard(…)` anchor (Guard B's
  `paragraphBounds`, shared). The shape is strict and the FRAGMENT is the
  deliverable — it ranks the next grammar rule (user story 9) — so quote the
  Oracle span, never "the compiler can't do this card". A marker inside the
  object literal, two paragraphs up, or with no issue ref exempts NOTHING and
  reds. Sibling `// hand-tail: <fragment> (#issue)` (issue #3867): same checks, a card
  hand-written by decision. (3) Sits in the one-time **baseline**
  (`convex/cards/__tests__/compilerRoundTrip.baseline.ts`, 1,719 cards), which
  cannot be APPENDED to and drains as cards graduate. Enforced by
  `compilerRoundTrip.test.ts`; scanner in
  `scripts/lib/compiler-gap-markers.ts`. Presence only — liveness is the
  network sweep's job, exactly as for Guard B.

    Each baseline row declares the DIRECTION of its defect (`COMPILER_GAP_ROWS`
    / `CARD_DEFECT_ROWS` / `UNDETERMINED_ROWS`, issue #3050, ADR 0114 §5), and
    the label is CHECKED against the card's live verdict rather than written
    (`scripts/lib/baseline-triage.ts`; report: `bun run oracle:triage`).

**Guard B polices markers; it does not licence them.** A `tracked-by:` ref
makes an already-accepted divergence findable — it never makes one
acceptable. The default is no marker: implement the clause.

**A MECHANIC is implemented WHOLE — never partially shipped behind a marker.**
When work on a keyword/keyword action/CR 701–702 rule begins, every subrule of
its CR section ships, on every surface (GRE, mutation, wire projection, UI
affordance, bot Move + valuation, serialization, debug scenario). A missing
capability the rule text implies is part of the work, scoped up front — not a
follow-up. The cost of a missing clause is that nobody knows it's missing: a
partial mechanic passes its own tests and reads as done while its tracking
issue rots. What stays outside scope: a DIFFERENT card's effect
that merely references the mechanic — but build the engine-side primitive its
own rule text implies (Foretell, CR 702.143d). If genuinely too
large for one PR, slice so intermediate states are engine capabilities with no
card exposing them, registry row `planned` until the last slice.

**Per-Op test regime (DSL cards).** The testing table below governs
`resolve()` cards and DSL cards introducing a new Op/construct combination. A
card whose `effects[]` uses ONLY already-exercised Ops (check
`interpreter.test.ts` coverage) needs **no hand-written per-card test** — its
proof is catalogue-wide and automatic:

1. `validateEffectScript` static sweep (`effectScripts.test.ts`): schema,
   refs, vocabulary, JSON purity, mutual-exclusivity.
2. The generated canned-scenario smoke test (`scenarioGenerator.ts` via
   `effectScriptSmoke.test.ts`), resolving through the real
   `resolveTopOfStack`. A script it cannot model is an explicit skip; a
   `card-dependent` one is ratcheted (`effectScriptSmoke.baseline.ts`).

A card introducing a **new Op** gets the full regime as that Op's permanent
test (interpreter unit + one wire-format assertion through
`projectPublicState`) — "new Op pays the entry fee once, reuse rides free"
(PRD #795).

## Testing requirement

- Every new function/behavior change needs tests in `convex/gre/__tests__/`.
- Tests reference their CR section (`describe("lands (CR 305.2)")`).
- Targeted `bunx vitest run <paths touched>` green before the PR; the full
  suite is Scheduled Health's (ADR 0191).

## Proof-of-failure (mandatory for every new guarding test)

**A test you have never seen fail is not evidence.** Write it first and see
it fail; then break the code it guards, watch it go red, revert (`bun run
proof` does the three). No receipt is owed (ADR 0191 §5): the run is a tool. The asymmetry it defends against: a test failing
wrongly is loud and fixed in minutes; a test passing wrongly is silent
forever — nothing else in the workflow distinguishes a load-bearing assertion
from a vacuous one.

Three shipped shapes it catches: (1) the test encodes the bug (asserts the
wrong current behavior); (2) the test asserts nothing (expected and actual are
the same object — beware code that mutates its argument in place; snapshot
with `structuredClone` before the act); (3) the test never reaches the code (a
hand-built view instead of the real reducer). Shape 3 has the structural rule:
SURFACE assertions must traverse `projectPublicState` /
`buildTriggerStateView`.

**Applies to** every test whose job is to catch something (regression,
catalogue guard, CR conformance, review-finding response). Not to routine DSL
coverage the smoke sweep provides. A test that still passes after you break
the subject is a finding — fix it before proceeding.

## Card testing convention (resolve() cards and new Ops)

Sets are colour-split directories (`sets/<code>/<colour>.cards.ts`, ADR 0043); each
non-trivial card gets a `describe` block in the parallel per-colour test file
(`sets/lea/red.cards.ts` → `sets/lea/__tests__/red.test.ts`). Shared fixtures:
`convex/cards/__tests__/setup.helper.ts` (`makeInstance`, `makePlayer`, `makeState`,
`pushSpell`) — never duplicate them.

| Card has                     | GRE test                                               | Wire format test                                |
| ---------------------------- | ------------------------------------------------------ | ----------------------------------------------- |
| `resolve()` (spell)          | yes — push, `resolveTopOfStack`, assert outcome        | only if visible client-side                     |
| `staticEffects[]` (layer 7c) | yes — `getEffectivePower/Toughness` with/without       | **YES, mandatory** — re-assert after projection |
| `activatedAbilities[]`       | yes — trigger via GRE entry point, assert state change | **YES, mandatory** if outcome visible on board  |

`staticAbilities[]` (keywords) has no row: it needs **no per-card test at all**.
`mechanicsRegistry.test.ts` already fails CI catalogue-wide when a shipped
keyword does not resolve to an `implemented` registry row (Guard A above).

**Every per-card test MUST call something.** A block that reads definition
fields and asserts them, with no engine entry point, no fixture builder and no
reducer between the read and the `expect`, is the definition written twice: it
goes red on correct edits, green on a card that is inert in the engine, and
counts as coverage while proving nothing.
`identity-only-card-tests.test.ts` reds one in `cards/sets/**` at PR time;
repo-wide, health's `check:test-hygiene` reds it unless named in
`scripts/lib/identity-test-allowlist.json`.

**Why wire tests are mandatory for visible effects:** the projection
(`convex/gameProjections.ts`) strips `card.card` → `{ id }`, reshapes arrays
(`library: { count }`, opponent `hand: null[]`); an effect reading fat fields
passes the GRE test and breaks silently on the client. Pattern:

```ts
const state = makeState(/* scenario */);
expect(getEffectiveToughness(state, target)).toBe(expected);
const projected = projectPublicState(state, 1, viewerId);
const slimTarget = projected.players[i].battlefield.find(
    (c) => c.id === target.id
)!;
expect(getEffectiveToughness(projected, slimTarget)).toBe(expected);
```

## End-to-end targeting test (mandatory for new target types)

A new `TargetRequirement.type` value MUST be tested at every site — GRE alone
is NOT sufficient:

| Layer    | What                                                       | Where                                  |
| -------- | ---------------------------------------------------------- | -------------------------------------- |
| GRE      | `getLegalTargets` returns correct targets                  | `convex/gre/__tests__/` or card test   |
| Backend  | `selectTarget` accepts the type (permanent + spell branch) | `convex/game.ts` integration test      |
| Frontend | `matchesTargetRequirement` marks cards clickable           | `src/lib/__tests__/card-utils.test.ts` |
| Frontend | `wantsSpellTarget` enables stack selection                 | `src/components/board/` test           |
| Frontend | `TARGET_LABEL` has an entry                                | `src/components/board/` test           |

**Every feature crossing GRE → game.ts → UI needs at least one full-path
integration test. Two pieces passing individually but failing together is a
shipped bug.**

## Frontend wiring analysis (mandatory for EVERY new card/mechanic)

A card fully correct in the GRE can be dead in the UI: the client sees only
**view reducers**, and every reducer can silently drop a field. This is the
single most common recurring bug class — all server-side tests pass, no
affordance appears. **Walk the reducers before marking done.**

| Reducer                                     | Lives in                                          | Drives                                               | Drop symptom                                                      |
| ------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------- |
| `projectPublicState` / `FullGameState`      | `convex/gameProjections.ts`                       | everything the board renders                         | effect reads a stripped fat field → wrong client-side             |
| `buildTriggerStateView`                     | `src/lib/card-utils.ts`                           | `getStackAbilities` hints + `canActivate` predicates | ability never offered (a dropped view field)                      |
| `getStackAbilities` gates                   | `src/lib/card-utils.ts`                           | whether an ability appears in the menu               | new cost shape ungated (always shown) or gated on a missing field |
| `matchesTargetRequirement` / `TARGET_LABEL` | `src/lib/card-utils.ts` / `src/components/board/` | clickable targets + prompt label                     | new type unhandled → nothing clickable / raw fallback             |

**Checklist per new card:**

1. New/read field on `CardInstanceState`? Confirm `projectPublicState`
   preserves it + wire-format test.
2. Activation cost gating on player/board state? Confirm
   `buildTriggerStateView` carries the field AND `getStackAbilities` gates it.
   The sweep `activation-affordability.catalogue.test.ts` auto-covers
   `exileFromGraveyard`/`life`/`removeCounter`; a **new cost shape** must be
   added to its `Shape` union.
3. New `TargetRequirement.type`? Full table above.
4. Any newly-depended-on reducer: at least one SURFACE test **through** the
   reducer (hand-built views mask dropped fields and do not count).

## Bot reachability analysis (mandatory for EVERY new card/mechanic)

The exact mirror of the section above. A card that resolves right AND renders
right can still be one the Bot never plays — it never enumerates the action,
cannot answer a choice the card raises, or has no opinion on whether the effect
is worth anything. Silent in a way the UI case is not: no test reds, the card
simply never shows up in a game against the Bot.

| Seam                                                   | Question                  | What already guards it                                                                  |
| ------------------------------------------------------ | ------------------------- | --------------------------------------------------------------------------------------- |
| `enumerateMoves` (`gre/moves.ts`)                      | is the action REACHABLE?  | **nothing catalogue-wide** — only per-mechanic `*.bot.test.ts`                          |
| `CHOICE_CANDIDATE_GENERATORS` + minimal-legal fallback | can the Bot ANSWER it?    | partial by design; no generator = never a search decision, no fallback = freeze         |
| `OP_VALUERS` / `OP_BENEFICENCE`                        | does it know it WANTS to? | both censused in the bot suite; a `"neutral"` sign needs a written reason (issue #3006) |

Procedure, checklist and the failure gallery: `docs/guides/bot-reachability.md`.

## Pending-choice wire safety (CR 406.3)

`pendingChoices` crosses the wire UNREDACTED — per-site safety discipline,
`subjectCardId` producer guard. Derivation: `docs/agents/gre-guards.md`
§ Pending-choice wire safety.

## Exhaustive target-type matching

Code switching on `TargetRequirement.type` MUST use an exhaustive helper or
list every union member (`reqTypes.includes("spell")` missing
`"spell-or-permanent"` is a bug). New type value → grep and update every
consumer.

## Serialization requirement

Every optional `GameState` field goes in `PERSISTED_OPTIONAL_KEYS` or
`TRANSIENT_KEYS` (`serialize.ts`; drift guard in `serialize.test.ts`, plus a
round-trip test with a non-empty value). Every optional `CardInstanceState`
field is ONE row of `CARD_FIELD_LIFECYCLE` (`gre/state/cardFieldLifecycle.ts`,
issue #4453: `codec` + `reset` — the row IS the compact/expand branch and the
reset-ladder line; never hand-write either) plus its value in
`__tests__/fixtures/everyOptionalCardField.fixture.ts`; `check:ts` names what you
forgot. Derivation: the module's doc comment.

## Lowering requirement (ADR 0189)

A Verdict is judged on a board rebuilt from a Scenario Spec: a field the spec
does not carry is a refused one. Every `GameState`, `PlayerState`,
`CardInstanceState`, `StackItem` and `CombatState` key owes a row in
`gre/loweringDispositions.ts` (`check:ts`), and the PR adding the key lowers
it: the spec field (`debugScenarioSpec.ts`: type, validator, normalizer), its
seed and lowering (`gre/scenarioBuilder.ts`), a value in
`__tests__/fixtures/loweringSpecimens.fixture.ts` for `loweringRoundTrip.test.ts`.
`inert` = changes neither the legal moves nor any outcome, reason given. A new
row pending on an issue reds `check:lowering-ratchet`. PR line:
`Lowering: <field> — <spec field | why inert>`.

## Convex I/O analysis (ADR 0188)

A diff touching a table, field, index or Convex read/write path owes the
analysis in `docs/agents/convex-io.md` (brief, PR `Convex I/O:` line). Blocks
landing: cold field on a hot row, unbounded `.collect()`, per-call re-read of
data fixed for the entity's life. Narrowed read set → read-set test.

## Code patterns

- Game state mutations are pure functions (no side effects, no async)
- Card definitions are DATA; `resolve()` only when justified
- Types from `convex/cards/types.ts` / `convex/gre/state.ts`; constants and
  helpers from `convex/gre/constants.ts` — never local
- Mana abilities use `useStack: false` (CR 605.3b)

## Doc comments: the mechanism, not an issue log (issue #6170)

Say what the code reads and why; history is git's. A comment block naming 3+
distinct `issue #N` is refused by `bun run check:issue-log-comments`; one
`(issue #N)` pointer is fine. Legacy blocks:
`data/issue-log-comments-baseline.json` (only shrinks; `-- --update` drops
rewritten ones).

## Primitive reuse (mandatory)

Target scale ~80k cards — one primitive per card does not scale. Before adding
a `SpellContext` primitive:

1. **Decompose** — expressible as a sequence of existing primitives?
   (Timetwister = `moveZone` ×2 + `shuffleLibrary` + `drawCards`)
2. **Generalize, don't add** — parametrize the almost-right primitive
3. **Orthogonality** — general zone/mana/life operation, never a card-shaped
   effect ("shuffleHandAndGraveyardIntoLibrary" fails; "moveZone" passes)
4. **Composition over flags** — sequence of simple primitives beats
   behavior-changing booleans

Still needed after all four? Flag it explicitly in the PR with why.

## Card definition checklist

When adding/modifying cards in `convex/cards/sets/`:

- Verify mana cost against Scryfall
- Map keywords to `staticAbilities[]` — Mechanics Registry name/pattern first
- Set `targetRequirement` for targeted spells
- **Effect Script by default**; `resolve()` only protocol-like with recorded
  justification; missing Op → issue, never a closure
- **One Oracle line = ONE Trigger Descriptor (ADR 0182; multi-event).** A
  sentence firing on several engine events ("put into a graveyard from
  anywhere" = `CREATURE_DIED` + `CARD_DISCARDED` + `CARD_MILLED`) is ONE
  `triggerDescriptors[]` entry whose head expands to an `event` array
  (CR 603.2) — duplicates render N times on the stack (UI bug), and
  `triggerDedup.test.ts` fails CI on same-`oracleText` duplicates. Reference:
  Worldspine Wurm (`rtr/green.cards.ts`). (Array-`event` abilities cannot read
  `$event` in a script — an event-inspecting trigger stays scalar `event` +
  `resolve`.)
- **Token/emblem art is mandatory setup (CR 114/111)** — a missing image
  renders a placeholder, silently
  server-side:
    - **Tokens (`createToken`)**: prefer a shared spec from
      `convex/cards/sharedTokens.ts`. Art is not wired: the engine stamps the
      creating object's printing as the opaque `sourcePrintId` and the client
      picks that edition's Token Print from the Card Prints table
      (`src/lib/tokenArt.ts`, ADR 0140; issue #4120). Pin `imagePrintId` on
      the spec only where the creating object is NOT the printing that names
      the token (a granted ability — Squirrel Nest — or an eternalize/embalm
      copy; see `ncc/colorless.cards.ts`).
    - **Emblems (`{ op: "emblem" }`)**: set `imagePrintId` on the
      `EmblemDefinition` (`convex/cards/emblems.ts`); guard:
      `emblemArt.test.ts`.
    - **Art match rule**: the card's OWN printing's token where it exists,
      else a same-characteristics substitute — sanity-check the era.
