# The Oracle compiler compiles, never authors: fail-closed and all-consuming, gold as the oracle, the lockfile as the source of truth

**Amended by ADR 0137 and ADR 0162 (2026-11-08, issue #8726):** 0137 §7 (grammar-first authoring) and 0162 §7.3 (registry-keyed Ops leave the Op census).

_Dated (2026-11-08, issue #8726): figures are readings of 2026-08-25. The lockfile "~11 MB" is now 21.7 MB (`data/oracle-compiled.json`); "~2,026 hand-written cards" is now 2,201 `defineCard(` calls; "34,890 Oracle cards" is now 35,353._

## Status

accepted (2026-08-25)

Amended by ADR 0137, ADR 0162 (index Status, issue #8699; see `docs/research/adr-audit-2026-11-07.md`).

## Context

Tolaria's card pool is ~2,026 hand-written `CardDefinition`s and grows one card
at a time. Against the 34,890 Oracle cards Scryfall tracks that is 5.8%; against
Premodern it is 1,307 of 5,375 (24.3%). PRD #2693 measured that most of the gap
is not new mechanics but new **compositions** of Ops the engine already has, and
proposed compiling Oracle text into Effect Scripts instead of writing cards.

The prior art is a warning, not a template. phase.rs — a Rust/WASM engine born
the same week — reaches 88% "supported" by parsing Oracle text permissively, and
its own audit reports ~4,700 cards silently misparsed. Every documented shape is
the same defect: **a rule matched part of its input and the remainder went
nowhere.** A dropped trailing filter ("target creature" for "target creature you
don't control"), a dropped intervening-if, a conjunction whose second half
vanished, "for each" collapsed to a constant, anaphora bound to the wrong
referent. None of it is visible in the output. The player finds out in a game.

The user's constraint is explicit and it is the whole design brief: **a compiler
that ships 10–20 broken cards per 100 is worse than no compiler.** Coverage is
cheap and worthless; correctness on what is covered is the only thing being
bought.

## Decision

### 1. Compile, never author

`convex/oracle/` is a pure module (no Convex, no `node:fs`, no network,
importable by scripts and by the client per ADR 0074) that turns an Oracle card
into a `CardDefinition` whose effect is an Effect Script (ADR 0045). It never
emits TypeScript and never emits a closure — `CompiledDefinition` is
`CardDefinition` with every function-valued field (`resolve`, `resolveSteps`,
`effect`, `entersTappedUnless`) **removed from the type**, so a compiler that
tried to author a closure would not type-check.

`resolve()` remains what ADR 0045 says it is: the fallback for protocol-like
cards, hand-written. The compiler does not chase it.

### 2. Fail-closed and all-consuming — as types, not as checks

The invariant is easy to state and easy to fake. It is enforced at four levels,
each structural rather than checked:

**Combinators carry no residue.** `RuleResult<T>` on success is `{ ok, value }`
and nothing else. There is no `rest` field, so a caller cannot forget to check
one. A `Rule<T>` consumed its entire span or it failed. Leaves are `atom` (exact
table lookup, no regex at all) and `pattern`, whose regex must be anchored
`^…$` — enforced by a **throw at construction**, because an unanchored regex
reintroduces prefix-matching invisibly.

**Structure is built by splitting, not by advancing a cursor.** `pair` and
`listOf` take their sub-spans from `String.split`, whose parts satisfy
`parts.join(sep) === span` as an identity. Coverage is algebra, not an assertion
someone remembered to write.

**There is no first-branch fallback anywhere.** `oneOf` is not `alt`: it runs
every alternative and requires **exactly one** to succeed; two successes are an
ambiguity and fail the card. `pair` likewise tries every occurrence of its
separator and fails if more than one split parses. Rule order is therefore not
load-bearing, which is the property being bought — a broad rule cannot shadow a
precise one.

**The slot router uses unique dispatch, not a priority ladder.** PRD #2693
sketched an ordered ladder (keyword → activated → triggered → static → spell). A
ladder is a first-branch fallback wearing a different hat, so the router instead
runs all six slots and requires exactly one to consume the line; zero is
`unparsed`, two or more is `unparsed` with an ambiguity reason. **Grammar v0 has
no catch-all slot** — spell text is refused, not best-effort parsed.

**A partial parse has no representation.** `CompileOutcome` is a union in which
`unparsed` carries no `definition` and `ready` carries no `gaps`. A
half-compiled card is not a value this codebase can hold.

**One unconsumed line fails the whole card,** not just that ability. A definition
missing one of its abilities is worse than no definition: it looks playable and
plays wrong.

### 3. Three states, five gates, all computed

`ready` requires: an all-consuming parse; every Op `implemented` in the Mechanics
Registry; every keyword `implemented` there; `validateEffectScript` green; the
generated smoke scenario green where there is a script to smoke; and the
definition surviving a JSON round trip unchanged. `quarantine` is any of those
failing, **with a reason** — it is not a soft pass, a quarantined row is as
unplayable as an unparsed one. `unparsed` is residue. States are computed; there
is no way to assign one.

The gates never throw. `planSmokeTest` throws on a script that has not passed
static validation, so the smoke gate is skipped when validation already failed
and wrapped in a catch otherwise: a gate that throws does not fail one card, it
aborts a 35,000-card run and the symptom is a lockfile that simply stops.

### 4. Gold as the oracle; precision is gated, recall is only reported

Every hand-written card is compiled from its own Oracle text on every run and
compared to the hand-written definition. **Of the cards the compiler accepts,
100% must match — this is a gate.** Recall (how many it accepts) is reported and
never gated: v0 refuses far more than it accepts by design, and a recall gate
would be direct pressure to accept doubtful cards.

Comparison is over the BEHAVIOURAL projection only — every ability, effect,
static effect, target requirement, cost rider. `manaCost`/`types`/`power` are
structured Scryfall fields no grammar touches, and `aiValue`/`aiCombatHint`/
`aiEffects` are hand-tuned Bot hints with no Oracle text behind them; comparing
them would measure the fixture. A **function is rendered as the sentinel
`"[closure]"`, never dropped** — `JSON.stringify` silently discards
function-valued fields, which would have let the harness bless a compiled card
as equal to a hand-written card whose behaviour lives in a `resolve()` body.

Two normalisations are stated rather than assumed: per-ability `id` and
`oracleText` are engine-internal handles and display strings; and a legacy
`effect` closure on a FIXED-OUTPUT mana ability is dead code, because
`convex/gre/effects/validate.ts` records that a mana authority recognises a mana
ability by its descriptor and "never by reading an `effects` body, which a
fixed-output mana ability does not execute at all".

Comparison runs through the real registry seam (`expandDefinition`, ADR 0046),
exported for this purpose — otherwise every implicit-keyword card (exalted,
prowess, fading N) reads as a compiler bug because the gold side has injected
abilities the compiled side has not yet been through the seam to receive.

Hand-written cards with **no `oracleText` field at all** are excluded from the
harness and counted separately. The input is missing, not empty; compiling `""`
would score a card with real rules text as a vanilla match. A missing fixture is
not a passing test.

### 5. The lockfile is the source of truth; the corpus is not committed

`data/oracle-compiled.json` is generated by `bun run oracle:compile`, never
hand-edited (the `card-index.json` pattern). One row per oracle id, with the
state, the definition when there is one, and — for `unparsed` — indexes into a
**fragment table deduplicated and sorted by how many cards each fragment
blocks**. That table is the grammar backlog: it is what ranks the next rule by
corpus count instead of by which card someone happened to look at.

_Amended 2026-10-20 (issue #6169)._ A row cites its fragments by **Fragment
Key** (a hash of the fragment's own text, reason and attribution), never by
index, and the table is sorted by content. Cited by index, three cards
graduating renumbered 17,522 rows (PR #6138), so any two grammar PRs
conflicted. The blast-radius order is still the backlog; readers compute it
(`compareFragmentRank`, `indexFragments` in `scripts/lib/oracle-fragments.ts`).

It is serialized with **one row per line** rather than by `JSON.stringify(…, 4)`
so a card moving `ready` → `unparsed` is a single changed line in review. It is
therefore in `.prettierignore`, and it is ~11 MB — accepted, because
diffability is the reason it is committed at all; if that becomes a problem the
lever is the fragment table, not the per-card rows.

The 24 MB Scryfall cache (`data/oracle-corpus.json.gz`) is **gitignored**;
`data/oracle-corpus.pin.json` is committed and identifies the exact bulk object
(uri, Scryfall's `updated_at`, row count, sha256), which is what "pinned" means
here.

The corpus is `oracle_cards`, not `default_cards`, because rules text is a
property of the oracle card. Layouts that are not cards (art series, tokens,
emblems, Vanguard/Scheme/Plane) are excluded. Paper-ness is **deliberately not**
filtered: `scripts/fetch-full-catalogue.mjs` documents that an `oracle_cards`
row is one representative printing which can be digital-only, so
`games.includes("paper")` on these rows asks the wrong question — measured here
at 702 Premodern-legal cards wrongly dropped (5,375 → 4,673).

### 6. The drift guard is tiered because the gate is offline

`bun run check:oracle` runs in `check:all:inner`. Full regenerate-and-diff needs
the gitignored corpus, and the gate is offline by contract, so the guard is
tiered and every tier that can run, runs:

1. **Header hashes** (always, offline): the lockfile pins a hash of the
   compiler's own source and a hash of the Mechanics Registry's names and
   statuses. Either changing changes what the compiler emits. This catches the
   failure that actually happens — a rule edited without regenerating.
2. **Pin agreement** (whenever the pin is present).
3. **Full regenerate-and-diff** (whenever the cache is present).

Tier 1 is not a weaker tier 3; shipping only tier 3 would make the guard a
silent no-op on every clean checkout, which is the shape of a guard that is not
there. So "the compiler's own source" has to mean the whole compiler: the
grammar under `convex/oracle/**` **and** the driver that turns it into the
lockfile — `scripts/oracle-corpus.ts` (input rows, reported formats),
`scripts/oracle-compile.ts` (fragment table, format tallies) and
`scripts/lib/oracle-lockfile.ts` (the serializer). Hashing the grammar alone
left the hole in exactly the place tier 1 exists to cover: a `buildLockfile`
change that genuinely alters the output passed tier 1 while tier 3 could not
run, so `check:oracle` exited 0 on a stale lockfile on the clean checkout
(review of #2795). The hash is a deliberate over-approximation in the other
direction too — it covers files like `gold.ts` that cannot change the output —
because a redundant regeneration is cheap and a missed one is silent.

### 7. Amendment 2026-09-17 (ADR 0137) — quarantine classes, Bot-play sweep, derived Op census

States stay computed and exhaustive (§ 3); what changes is what the smoke gate
may conclude, one new gate, and one census the lockfile now yields.

**7.1 Two classes of smoke skip.** A generated-scenario skip whose reason is
covered by the Op's own permanent test (a dormant regeneration shield, an Op
that suspends for a Pay/Skip decision, an untap the generator already seeds
untapped) no longer quarantines the card — it is the per-Op regime of ADR 0045
applied to a Compiled Definition exactly as to a hand-written one. A skip that
is card-dependent (`$source` targeting, a zone or object the generator does not
model, an amount announced at cast time) quarantines the card until the form
that produced the clause has a golden fixture (ADR 0137) — which is computed,
because the Grammar Rule that emitted the clause carries its fixtures. A
card-dependent skip raised on an `if` — an operand the single canned scenario
cannot size, "if you control a <kind>" — is also cleared when the branch
planner (`planSmokeBranches`) runs the script, one world per outcome, with no
card-dependent skip left (issue #6747). An outcome whose taken branches hold
no Op runs too, on a board seeded for the branches not taken, and asserts they
changed nothing (issue #6748). Measured
before the amendment: 711 of 823 quarantined cards were smoke skips, 395 of
them the `$source` class.

**7.2 Bot-play sweep.** Every card that reaches `ready` is played by the Bot at
both seats in its generated scenario — deterministic, fixed iterations — and
the lockfile records `botReach`: `played`, `ignored` (never chosen while
affordable, neutral valuation) or `frozen` (no legal move, or an expected
input the driver cannot answer). `frozen` is a new computed quarantine reason,
`bot-unreachable`; `ignored` does not withhold the card. Reasons aggregate by
form into Bot Gaps, ranked like Grammar Gaps. The sweep runs in
`oracle:compile`, incrementally (cache keyed by definition hash and Bot
hash) — never in `check:pr` or `land`.

_As built (issue #3830)._ The player is `convex/gre/ai/botReach.ts`; the cache
is the committed lockfile itself — each `ready` row carries `botReach` (and a
`botGap` key when not `played`), the header the `botHash` those verdicts were
played under, and a ranked `botGaps` table sits beside `fragments`. The Bot
hash is a cache key, never a drift condition: `check:oracle`'s regenerate tier
and `oracle:compile --check` carry the committed verdicts forward on unchanged
definitions and never play, so a Bot edit does not red the gate; the next
`oracle:compile` re-plays (`--replay-bot` forces it for an engine edit the
hash does not cover).

**7.3 Derived Op census.** An Op of the Mechanics Registry is grammar-covered
when at least one Compiled Definition — `ready` or `quarantine`, since
quarantine is a trust gate on the card, not on the grammar — emits it. An
implemented Op that no definition emits must have a row in the Grammar Gap
allowlist naming its issue; the allowlist can only shrink, and a new Op never
enters it. Presence is checked offline by `check:gaps`, which runs in
`health` (per batch of landings and before a release), not in the PR gate;
liveness of the issues is the network sweep's, as for Guard B.

## Consequences

- Grammar v0 covers vanilla cards, keyword lines and mana abilities: **1,127
  ready / 130 quarantine / 33,633 unparsed** of 34,890; Premodern 222 ready of
  5,375. That number is small on purpose. The four remaining slots and the six
  shared sub-grammars (target filter, quantity, duration, condition, player ref,
  zone ref) ship as stubs **that fail**, with their own tests, so #2697–#2700
  extend rather than invent.
- A stub that returns a neutral value would be a silent misparse waiting for its
  first caller; every stub in this module fails and names its ticket.
- Cards with a basic land type are `unparsed`: CR 305.6 gives them an intrinsic
  mana ability the text box does not state, and the catalogue answers "should
  the definition carry it explicitly?" both ways for load-bearing reasons
  (`getBasicLandMana` returns only the FIRST basic subtype's colour). Guessing
  would be a precision failure; see `docs/findings/`.
- Compiled rows are not yet hydrated through `getDefinition` — that is #2702.
  Until then the wire-projection round trip is proven catalogue-wide against
  gold in `convex/oracle/__tests__/wireProjection.test.ts`, where the registry
  is available, rather than faked inside the gate.
- Every grammar rule carries a one-line CR citation; `cr:lint` covers this
  module like the rest of the engine.
- **`check:oracle` lives in the SHARED `check:all:inner`, so a Mechanics
  Registry edit reds the gate for every lane** — the registry hash is an input
  to the lockfile, and any PR adding a keyword or flipping a row's status must
  regenerate. That is the guard working, but the remedy has to be reachable
  offline-first, because `data/oracle-corpus.json.gz` is gitignored:
  `bun run oracle:compile` on a machine that has never fetched the corpus exits
  1 on the missing cache, and a contributor is left inferring a bootstrap step
  from a hash mismatch. So the fix line printed by
  `scripts/check-oracle-lockfile.ts` is corpus-aware — when the cache is absent
  it names the one-off `bun run oracle:corpus` fetch FIRST, then
  `oracle:compile`. Same problem and the same shape of answer as
  `catalogue:ensure` (`scripts/ensure-full-catalogue.mjs`): a generated artefact
  that is not in git must name its bootstrap at the point of failure. The one
  difference is deliberate — `catalogue:ensure` runs its generator itself, and
  this check must not, because the gate is offline by contract: a check may TELL
  you to hit the network and may never do it for you.
- **`data/card-index.json` is the same shared-gate coupling and a far more
  frequent one**: `buildLockfile` derives `formats[*].pool` from it, so every PR
  that ships or removes a card changes the lockfile and must regenerate, and
  tier 1 cannot see it (the index is data, not compiler source) — the mismatch
  surfaces only where the corpus is cached. The remedy is offline
  (`bun run oracle:compile`), so this is a cost of the guard rather than a hole
  in it.

## Alternatives considered

- **A priority ladder for slot routing** (as PRD #2693 sketched). Rejected: it
  is first-branch fallback, and it makes rule order silently load-bearing.
  Unique dispatch costs six rule runs per line and buys order-independence.
- **Standard `{ value, rest }` combinators with an all-consuming check at the
  top.** Rejected: one checked exit is one place to forget, and every
  intermediate call site can still drop `rest`. Removing the field removes the
  failure mode.
- **Committing the corpus** so the drift guard could always regenerate.
  Rejected: 24 MB of third-party data that changes weekly, whose only role is to
  produce an artefact the repo already commits.
- **Gzipping the lockfile** to cut 11 MB to ~1 MB. Rejected: it would end
  reviewable diffs, which PRD #2693 names as the point of committing it.
- **Gating recall as well as precision.** Rejected: it is an incentive to accept
  cards the grammar does not really understand, which is the failure being
  designed against.

## References

- PRD #2693 (Oracle compiler), issue #2694 (this slice), #2697–#2700 (slot
  grammars), #2701 (Guard C), #2702 (hydration)
- ADR 0045 (Effect Script), ADR 0046 (registry seam), ADR 0074 (authority
  boundary), ADR 0080 (Full Catalogue / `default_cards`), ADR 0098 (vendored CR)
- CR 113.3a–d (ability categories), CR 201.5 (self-reference), CR 205.1 (type
  line), CR 207.2a (reminder text), CR 305.6 (basic land types), CR 602.1a
  (activation cost), CR 605.1a / 605.3b (mana abilities), CR 702.1 (keywords)
