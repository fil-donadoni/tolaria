# Bot glossary — the play-Bot's jargon, for readers who have never built one

**Read this when a bot document uses a word you cannot place** — `FPU`,
`prior`, `leaf`, `rung`, `verdict`. Each entry says what the thing IS, in plain
words, and then where it lives in this repo. It is a lookup table, not a
tutorial: read the entry you need and go back to the document you came from.
The domain terms that are part of the project's shared language (Brain, Test
Position, Verdict, Ladder, …) also appear in `GLOSSARY.md`; this file is the
wider working vocabulary around them, including textbook search terms that
`GLOSSARY.md` deliberately leaves out.

Every entry has an anchor (`bot-glossary.md#the-term`) so other documents can
link a word straight to its meaning.

**This file describes the Bot as it IS, not as a roadmap planned it.** A
change that moves a default, a knob, a count or a metric named here updates
the entry in the same PR (CLAUDE.md § Docs follow the change). Last
reconciled against the code at `3f750884247a` (2026-11-07).

---

## How the Bot decides — the pipeline

<a id="brain"></a>**Brain** — the component that computes the Bot's next move.
It only _proposes_; the engine (GRE) validates and applies, exactly as it does
for a human's click. Runs in the browser, in a Worker, never on the server
(ADR 0074). Code: `src/lib/ai/brain.ts`, `src/lib/ai/brain.worker.ts`.

<a id="move"></a>**Move** — one legal thing the Bot can do right now: play a
land, cast a spell with given targets, activate an ability, declare these
attackers, pass. The Brain chooses among Moves; it never invents one. Code:
`convex/gre/moves.ts` (`enumerateMoves`, the `Move` union).

<a id="enumerator"></a>**Enumerator** — the function that lists every legal
Move in a position. If a Move is not enumerated the Bot can never take it,
however good it is; "the bot never uses X" is usually an enumerator gap, not
a search gap. Code: `enumerateMoves` in `convex/gre/moves.ts`.

<a id="executor"></a>**Executor** — turns the chosen Move into the same
sequence of server mutations a human's clicks would produce. Code:
`src/lib/ai/executor.ts`.

<a id="shouldthink-gate"></a>**shouldThink gate** — a cheap yes/no check run
before any search: is this the Bot's decision at all, and is there anything
but `pass` to choose? When the answer is no the Bot moves instantly. Code:
`convex/gre/shouldThink.ts`.

<a id="search-budget"></a>**Search budget** — how much thinking one decision
may cost, expressed as a number of [iterations](#iteration) and/or a
wall-clock cap in milliseconds. Tests and the [ladder](#ladder) always fix
iterations, never time, so results are reproducible on any machine. The
iterations are ROOT VISITS (ADR 0185): a search that continues a
[kept tree](#kept-tree) holding 200 visits runs 200 more to reach 400. Code:
`SearchBudget` in `convex/gre/search.ts`; presets in `convex/gre/difficulty.ts`.

<a id="kept-tree"></a>**Kept tree / tree reuse** — the Brain Worker keeps the
tree its last search grew, and the next consult continues from the subtree the
game moved into instead of an empty tree (issue #10470, ADR 0185). The consult
names what was played since as tree keys (`src/lib/ai/consult-path.ts`); the
Worker walks them (`convex/gre/ai/treeReuse.ts`) and drops the tree — a fresh
search, as before — on any doubt: another game, seat or catalogue, a step it
cannot name, or an observation the Bot made on the way (its own draw, a
reveal). A decision's trace says how many visits it kept (`iterationsKept`):
one that kept none reproduces from its board; one that kept some does not.
Tests and the blade always search a fresh tree.

<a id="pondering"></a>**Pondering** — the Brain Worker grows the
[kept tree](#kept-tree) while the human decides (issue #10472, ADR 0185
Amendment I): the page posts the Bot's projection of the human's decision,
the Worker re-roots the kept tree there and searches it in 50 ms slices
(`convex/gre/ai/ponder.ts`, `src/lib/ai/brain-ponder.ts`), and the next
consult continues from the subtree under the move the human actually played.
It stops on a consult, a hidden page and a node cap (lower on a phone); it
runs on phones too. A decision's trace says what it pondered
(`ponder.iterations`, `ponder.kept`): a decision with pondered visits also
depended on how long the human took. Tests ponder a fixed number of
iterations, never wall-clock.

<a id="difficulty"></a>**Difficulty** — a named preset carrying TWO knobs
(`convex/gre/difficulty.ts`): a [search budget](#search-budget) and the
[deck knowledge](#deck-knowledge) the search may hold about the opponent.
Three presets — `medium` (1500 ms), `hard` (3000 ms), `expert` (the default,
8300 ms), each at most 400 iterations (issue #14988) — but only `expert` is played: the
levels are switched off (`DIFFICULTY_OFFERED`, issue #10113, owner ruling in
issue #10027), no surface offers a choice, and a game stored at `medium` or
`hard` plays at `expert`. The presets keep their shape so a level can come back
once it differs in the field. For now all three know the opponent's decklist
(`DIFFICULTY_KNOWS_OPPONENT`, issue #8692), so they differ by budget alone; the
record stays so a level can be switched off later. A stronger Bot is the same
Brain given more budget, not different logic; there is no "weak bot" code
path.

<a id="time-management"></a>**Time management / early stopping** — spending
less of the [budget](#search-budget) when the decision is already settled and
all of it when candidates are close. The settled case is detected in iteration
counts (one move's visits cannot be overtaken by any other with what remains),
so an untimed search stays deterministic. Under a time cap "what remains" is
the smaller of the iteration budget's remainder and what the clock still
allows at the search's measured rate (issue #11993), so a settled decision
closes before its cap. Built (issue #2685): `rootDecisionSettled` and
`clockAwareRemaining` in `convex/gre/search.ts`, reported in the
[DecisionTrace](#decisiontrace) as `stoppedBy: "settled"`.

<a id="time-bank"></a>**Time bank** — the time a decision leaves unused under
its preset's cap is credited to the game (one bank per game and Bot seat,
empty at the start and after a reload), and a later search still contested at
its cap draws on it and goes on — until its pick settles, the credit is spent,
or it reaches the preset's ceiling, twice its cap (16.6 s at `expert`, owner's
ruling, issue #11994). A search that settles before its cap draws nothing, so
the credit accumulates across simple decisions; the bank never goes below
zero, so a game's searches never spend more than their caps alone allow. The
consult timeout, the driver's watchdog and the server's Bot deadline are
derived from the ceiling (`LONGEST_SEARCH_TIME_MS`), so a banked search ends
as a move, never as a timeout. An untimed budget is never lent to: the blade
and every test replay as before. Code: `convex/gre/searchBank.ts` (the
arithmetic), `SearchBudget.loanMs` (the search's draw),
`src/lib/ai/search-bank.ts` (the page's banks); the game's report carries
`bank.earnedMs`, `bank.spentMs` and `bank.extended`.

## The search

<a id="mcts"></a>**MCTS (Monte Carlo Tree Search)** — a way to pick a move
without knowing the game's theory: build a tree of "what if I do this, then
they do that", grow it where the results look promising, and at the end play
the move that was explored the most. Each growth step is an
[iteration](#iteration).

<a id="ismcts"></a>**ISMCTS (Information Set MCTS)** — MCTS for games with
hidden information (the opponent's hand, the library order). Every iteration
first guesses a concrete possible world (a [determinization](#determinization))
and searches that world; over many iterations the guesses average out. Code:
`convex/gre/search.ts`.

<a id="determinization"></a>**Determinization** — one concrete guess of the
hidden information (a shuffled library, a plausible opponent hand, the
outcome of every coin flip, random discard or shuffle still to come) so the
search can reason about a fully-known position. Re-drawn every iteration.
Code: `convex/gre/determinize.ts`.

<a id="option-set-view"></a>**Option-set view** — how the search keeps the
simulated opponent from mixing up worlds that the opponent, unlike the Bot,
can tell apart (issue #8939). All [determinizations](#determinization) share
ONE tree, so one opponent decision point is reached from worlds where the
opponent holds a counterspell and from worlds where it does not. If those
worlds pooled their results, "pass" would also count every world where
passing was the opponent's only move, and an opponent holding the counter
would never learn to let a spell resolve and counter the next one (the
textbook name is _strategy fusion_). So at each opponent decision point the
search keeps separate statistics per set of moves the opponent has in that
world, while the positions after its move stay shared — the Bot's own later
decisions still cannot see the opponent's hand. Code: `opponentOptionView` in
`convex/gre/search.ts`.

<a id="controlled-seat-pick"></a>**Controlled-seat pick** — the move the Bot
makes for a player whose turn it controls (Turn Control, CR 724; ADR 0181).
Not a tree search: the controlled seat's legal moves, each read one ply ahead
by the rollout policy in the BOT's interest — the policy maps a mover to its
Acting Player, so a seat the Bot controls is played against itself (its
removal on its own creature) and the Bot's own seat under a human's control
is played against the Bot. Inside the tree the same map decides whose
interest a node's statistics are stored in (`Edge.interest`): a seat the Bot
controls is a Bot node, so a control effect is valued by the turn it buys
(ADR 0181 Amendment I). Code: `controlledSeatPick` in `convex/gre/search.ts`;
`handleBrainRequest` routes to it when `actedSeatFor` names a seat that is
not the Bot's own.

<a id="deck-knowledge"></a><a id="opponent-model"></a>**Deck knowledge /
opponent model** — what the search is allowed to know about a seat's hidden
cards, named one seat at a time (`DeckKnowledgeBySeat`, issue #2789). The
Bot's own library is always rebuilt from its decklist (content public to its
owner, order hidden). For the OPPONENT there are two worlds:

- **Informed** — the seat's decklist is supplied, so every determinization
  SAMPLES the opponent's hand and library from the cards that list still
  admits, and the simulated opponent casts real spells. Live play supplies
  it at every [difficulty](#difficulty) (`useVsAiDriver` builds the `informed`
  list from the human's seat).
- **Blind** — no entry for the seat: its hidden cards stay anonymous
  placeholders that resolve to no card definition, so in every rollout the
  simulated opponent casts NOTHING from now to the end of the game. A
  systematic optimism no budget corrects, so no preset searches against it
  today. The ladder's `SearchVariant.opponentModel: "blind"` forces this world
  on purpose (issue #2791), to measure what the knowledge is worth by removing
  it.
- **True hand** — a measuring device, never a production world: the Arm
  Census's `SearchVariant.opponentModel: { kind: "true-hand", share, hands }`
  holds the opponent's real hand, supplied by the census harness, in a fixed
  `share` of the worlds (`clairvoyant` = every world, `dose-25` / `dose-50`),
  and samples the library from what is left once that hand is struck. Selected
  without `hands` it throws. The harness (`src/lib/ai/selfplay/armCensus.ts`)
  searches every arm, and an independently seeded Clairvoyant judge, on the
  deciding seat's wire viewpoint; the game continues on the base arm's move.
  The reading (`src/lib/ai/selfplay/armCensusReading.ts`) turns its records
  into flip rates, the signal, the dose capture and the exit-rule verdict,
  with intervals resampled over games. Run it with `bun run arm-census`
  (locally on a small slice, or sharded by position on the hand-dispatched
  [`arm-census`](github-pipeline.md#arm-census) workflow): [Arm
  Census](arm-census.md).

PRD issue #2787 (opponent model) is CLOSED: it delivered the informed seat
above (issues #2789, #2791). Nothing replaces the placeholders; the owner's
decision (2026-11-07, issue #8692) retired the blind presets instead —
knowledge at every level, budget the only difference.

<a id="iteration"></a>**Iteration** — one pass of the search: pick a path down
the tree ([selection](#selection)), add one new node ([expansion](#expansion)),
play the position out a little ([rollout](#rollout)), score where it ended
([leaf](#leaf) → [reward](#reward)), and write that score back up the path
([backpropagation](#backpropagation)). Budgets are counted in iterations;
production plays ~400 per decision.

<a id="node"></a>**Node / child / edge** — a node is a position in the tree; its
children are the positions reached by each legal [Move](#move); the edge
between them carries the statistics (visits, total reward) the search uses to
choose where to go next.

<a id="root"></a>**Root** — the tree's top node: the real, current position.
The **root move** is the move finally played; it is chosen from the root's
children by `selectRootMove`.

<a id="selection"></a>**Selection** — walking from the root down through
already-expanded nodes, at each step choosing a child by a rule that balances
"looks good so far" against "barely tried yet" (see [UCB1](#ucb1),
[PUCT](#puct)).

<a id="expansion"></a>**Expansion** — adding a not-yet-tried child to the tree.
This search opens exactly one new child per iteration (one per legal Move, on
first visit); nothing caps how many children a node may eventually have.

<a id="branching-factor"></a>**Branching factor** — how many legal Moves a
position has. An MTG main phase often has 75–90 (every castable card × every
target × every way to tap for it). With 400 iterations and 80 children, each
root child gets ~5 visits — the reason the search alone cannot separate close
candidates and why [priors](#prior) matter.

<a id="ply"></a>**Ply** — one decision by one player; two plies make a full
"my move, your move" exchange. Depth is counted in plies.

<a id="rollout"></a>**Rollout / playout** — after expansion, playing the
position forward with a cheap policy (here: pick the move whose immediate
evaluation is best, with a 25% chance of a random move instead) until the
[horizon](#horizon), to get a rough sense of where the line leads. On a ply
with more than three candidates the "best" is read among three only
(ADR 0184): the decline (`pass`, or the empty attack or block declaration)
and two of the rest by move kind. On a block declaration one of the two is
the widest block; on an attack declaration they are everybody attacking and
the strongest creature attacking alone. An Instant cast from hand at a
permanent in an **idle window** — nothing on the stack, no declared attack —
is read as discouraged: a small penalty in the "best" pick and never the
random move, so a held removal is kept for the threat that comes later
instead of being spent at the next window (issue #10371,
`isIdleWindowInstantCast`; the `no-idle-cast-guard` variant turns it off).
An Instant aimed at a player or with no target is not: waiting buys it no
choice of target, and nearly every rollout window is idle, so the guard
would keep a draw spell out of the playout altogether. A
**truncated** rollout stops early and evaluates the position instead of
playing to the end.

<a id="horizon"></a>**Horizon** — where a rollout stops. Here: the precombat
main phase of the first turn after the search ROOT's on which the Bot is
active (ADR 0015, Amendment I), capped at 6 turns. It is measured on the
root's clock, never from where a rollout happens to start, and the tree stops
descending there too, so every candidate is scored at the same game-clock
point. A payoff that only shows up beyond the horizon is invisible to the
search — one of the named causes of a [beyond-budget](#beyond-budget)
position. One payoff is read past it: with fewer cards in its library than the
decking horizon and a card of its own that wins off a small library (Thassa's
Oracle), the Bot's next turn is played out on a copy, and only a win it reaches
replaces the score at the boundary (ADR 0015, Amendment II, `horizonLeaf`).

<a id="leaf"></a>**Leaf** — the position at the end of an iteration, where the
rollout stopped. It is scored by the [evaluation](#evaluation); that score,
mapped to a [reward](#reward), is what flows back up the tree.

<a id="backpropagation"></a>**Backpropagation** — writing the leaf's reward
into every edge on the path back to the root, so visits and average reward
accumulate. Done adversarially: a reward good for the Bot is bad for the
opponent's edges.

<a id="ucb1"></a>**UCB1** — the classic selection rule: score each child as
_average reward so far + c × √(ln(parent visits) / child visits)_. The second
term is the "curiosity bonus": it shrinks as a child gets visited, so untried
children get a turn. The constant `c` (`UCB_C = 1.4`) sets how curious the
search is. Live play's main action space no longer selects by UCB1 alone: it
runs [PUCT](#puct), which keeps this term and adds a prior's. Flat UCB1 plus the
decaying structural priors below survives as the `no-action-priors` control arm
of an A/B.

<a id="prior"></a>**Prior** — a guess, made before any search, of how
promising each child is. A prior biases _which children get visited first_;
it never removes a child. A move with a low prior is visited late, not never.
Three kinds exist in the code, all on in live play:

- **Structural priors**: `reactivePrior` adds a bonus that decays as
  `c / (1 + visits)` to the reactive lines — hold priority with an instant in
  hand, the attack that baits a block, the response in its window (ADR 0021,
  issue #223); [choice nodes](#choice-node) carry an ordering prior per
  candidate (PRD #1423).
- **Action priors from the [policy value](#policy-value)**:
  `computeActionPriors` normalises each child's one-ply score inside its node
  (min–max, floor 0.05 on the worst move, summing to 1) and feeds it to a
  PUCT selection with [FPU](#fpu) (issue #2684, PR #2867; live since issue
  #8700, `DEFAULT_ACTION_PRIORS`). The sweep that landed it found `c = 0.15`
  the largest value keeping the `must` tier green (at 0.2 the Bot chump-blocks
  non-lethal damage). `LADDER_VARIANTS["no-action-priors"]` turns them off.
  Two tactical **policy features** feed this prior (and the rollout default
  policy) as evaluation terms (issue #8701): `combatReserve` scores a
  sorcery-speed cast that taps out of a held instant before the Bot's own
  combat below the same cast after it, and `landTempo` makes the
  enters-tapped land the better drop on a turn whose open mana the hand cannot
  spend. Both are fitted weights (`combatReserveWeight`, `landTempoWeight`);
  their sign is pinned one ply deep in `policyTimingFeatures.bot.test.ts`.

<a id="puct"></a>**PUCT** — UCB1 with [priors](#prior) folded into the
curiosity bonus: children with a higher prior get their turn sooner. The
selection rule AlphaZero-family engines use; at small budgets it is the
published highest-confidence lever for strength (research `#1894`). Built in
`convex/gre/search.ts` (`puctBonus`, `puctDescend`), ON in live play at
`c = 0.15` (issue #8700); [UCB1](#ucb1)'s term stays, this one is added to it.
The [DecisionTrace](#decisiontrace) names the rule that ran
(`selectionRule`) — see [Prior](#prior).

<a id="fpu"></a>**FPU (First-Play Urgency)** — what value to assume for a child
that has never been visited. Plain UCB1 treats "never tried" as infinitely
urgent, so every child must be tried once before any gets a second visit —
ruinous with 80 children and 400 iterations. FPU instead gives an untried
child a provisional value (typically slightly below its parent's), so the
search can revisit a good child before it has touched every bad one. Built
beside PUCT (`config.fpu`, parent mean minus a reduction), ON in live play at
`fpu = 0.15` (issue #8700).

<a id="saturation-prior"></a>**Saturation Prior** — a selection term added
at the Bot's own attack and block declarations below the [root](#root), once
every child is opened and when they all carry the same mean
[reward](#reward): the child with the best one-ply policy value scores
`saturationPriorC` above the worst, linearly between. Past the reward clip
(`materialFull`) every leaf scores the same, so [UCB1](#ucb1) has nothing to
exploit and the [action priors](#puct), built from the clipped reward, are
uniform: a root move with eight continuations is read through all eight
averaged while one with two is read deeper, and the root's material tie-break
then prefers the move with fewer continuations. The prior deepens the line the
Bot would play instead. It reads the cached policy value, never the children's
sampled [margins](#margin). It stays off wherever the Bot may `pass`: the even
spread over a priority window's moves is what prices waiting below acting. Off
at an opponent's node and at the root too. Measured in
[reward-saturation-selection](../research/reward-saturation-selection.md)
(issue #9095). Code: `saturationPriorTerms` in `convex/gre/search.ts`; the
`no-saturation-prior` variant turns it off.

<a id="beam"></a>**Beam / beam search** — keeping only the K best-looking
candidates at each level and discarding the rest outright. Cheap, but it
throws away lines whose payoff comes later than their cost — in MTG that is
every sacrifice-then-payoff, fetch-then-cast, and combo-piece-first line. The
soft alternative is a [prior](#prior): bias, don't delete.

<a id="top-k"></a>**Top-K** — capping a candidate set to its K best by
[prior](#prior) _before_ it enters the tree. Used on [choice nodes](#choice-node)
(`CHOICE_TOP_K = 8`), whose raw candidate sets (subsets of cards, orderings)
are combinatorial. A form of beam, accepted there because the generator that
produces the candidates is also the one that can prove what it dropped.

<a id="progressive-widening"></a>**Progressive widening** — letting a node open
more children only as its visit count grows. Measured in this repo as barely
firing at 400–1200 iterations (`#1259`); not used.

<a id="dominance-pruning"></a>**Dominance pruning** — removing a Move from the
root's candidates because it is _provably_ no better than passing: casting a
board wipe on an empty board, an edict with nothing to sacrifice. One case is
dominated by a sibling instead of by passing: a planeswalker's tick-up whose
resolution changes nothing (re-elking an Elk) loses to another of its loyalty
abilities that costs at least as much and does something (`#8729`). Another
is dominated by a LINE: a spell cast at full cost loses to a pure self cost
reducer cast first when the reducer then the same spell reaches the same board
plus the reducer, with nothing the full-cost line could still cast (Ruby
Medallion before Gray Ogre on four Mountains, `#10645`,
`convex/gre/ai/sequencingDominance.ts`). "Provably"
is the contract — a proof from the effect's own semantics, never a heuristic
guess. Code: `enumerateMoves(…, { pruneDominatedNoOps })` in
`convex/gre/moves.ts`; applied at the root only (per-node cost measured at
~43% of wall clock).

<a id="choice-node"></a>**Choice node** — a decision the rules ask for in the
middle of a move (pay the punisher cost or not, which card to fetch, which
mode) represented as a node in the tree, so the search reasons about it
instead of taking a default. Before choice nodes the playout simply stopped at
such a decision, which is why the Stifle + Dreadnought line was invisible.
Code: `convex/gre/ai/choiceCandidates.ts`, `choicePriors.ts`.

<a id="candidate-generator"></a>**Candidate generator** — the per-kind function
that lists the sensible answers to a [choice node](#choice-node) (and their
[priors](#prior)). A choice kind with no generator is not a decision the search
can see; the Bot either freezes or takes an arbitrary default. A generator may
also decline a particular choice: a `name-card` is a node only when the name
decides what the effect does — sought in the chooser's own library
(`nameSoughtIn`, issue #8709 — Demonic Consultation; or read off an Effect
Script that digs the top cards for it, `nameDugFromOwnLibrary`, issue #14754 —
Tamiyo, Collector of Tales: names the library holds, plus one it does not,
which bins the dug cards), or in a hand the
resolving script discards the named cards from (`nameSoughtInHandOf`, issue
#9551 — Cabal Therapy: the revealed hand and the decklist's unseen remainder
are the candidates), or chosen as an as-enters name LOCK enters
(`nameLockScopeOf`, issue #10225 — Pithing Needle, Meddling Mage: one branch,
the name whose denial hurts the opponent most, `rankNameLockName`, the ranking
the live default reads too); every other name window keeps its one forced
answer or stops. A search whose picks become the chooser's WHOLE library
(`remadeLibrarySize`, issue #14452 — Doomsday) is answered pile by pile, never
card by card: when a card of the pool, the hand or the battlefield wins off a
small library, every candidate pile holds it with the draws the board can pay
for, and the order of the result is a node too, the winning card at each depth
(`libraryPile.ts`). Any other reordering of a library's top keeps its one
answer, best card first.

## Scoring a position

<a id="evaluation"></a>**Evaluation (eval)** — the number that says how good a
position is for a player: a weighted sum of life, untapped mana, permanents,
[card value](#card-value) in hand, creature quality, the [danger
clock](#danger-clock), plus combat terms. "Forge scale" (a vanilla 2/2 ≈ 160
points). The weights are one data object (`EvalWeights`, issue #2683) FITTED
from player [Verdicts](#player-verdict) by the Weight Fit (ADR 0124; the
[fitted evaluation](#fitted-evaluation) entry), no longer hand-tuned. Code:
`convex/gre/evaluate.ts` (ADR 0018), `convex/gre/ai/evalWeights.ts`,
`convex/gre/ai/fittedEvalWeights.ts`.

<a id="margin"></a>**Margin** — the Bot's evaluation minus the opponent's: the
signed number the search actually compares.

<a id="reward"></a>**Reward** — the margin squashed into 0…1 so the search can
average it: ~0 = lost, ~1 = won, the open middle linear in margin and
clipped at ±`materialFull` — past it every leaf scores the same, which is the
blindness issue #8954 measured; the `reward-soft-tail` variant
(`materialLinearShare` 0.6) replaces the clip with a compressive, strictly
monotone tail, measured and not yet the default (ADR 0176). The **reward
bands** reserve the top and bottom quarter for positions that are won or lost
outright, so a win dominates any material count. Code: `rewardFromValue` in
`convex/gre/search.ts`.

<a id="root-heuristic-share"></a>**Root Heuristic Share (λ)** — the fixed
share the one-ply [evaluation](#evaluation) of each root candidate (the
position right after the move, before any rollout, mapped to a
[reward](#reward)) holds in the Brain's root verdict: every root rule reads
ONE score, `(1 − λ) · mean rollout reward + λ · one-ply reward`. A candidate
with no memoized one-ply value blends with its own mean; at a starved root
(under two iterations per candidate) the one-ply reading never weighs less
than the eight virtual rollouts it always counted for, so λ is a floor there.
λ = 0 is the pre-#9045 Brain, whose root heard the one-ply reading only when
starved and let it fade. Chosen by a measured grid, bounded below by the
issue #8954 position (the rollouts alone ranked "they draw three" first) and
above by the held-trick entries where only the rollouts see the window a
greedy cast gives up (ADR 0177). Code: `rootHeuristicShare` in
`convex/gre/ai/evalWeights.ts`, `makeRootScorer` in `convex/gre/search.ts`;
the Decision Trace shows it as `h` (one-ply reward) and `s` (score) beside
`r` (mean reward).

<a id="indifference-band"></a>**Indifference band** — the range of margin
inside which two root candidates count as tied (`OUTCOME_EPS` on the reward
scale). Measured at ~100 margin points (≈ 12.5 life, ≈ 0.6 of a vanilla 2/2):
99.5% of real decisions fell inside it when measured (issue #1893,
2026-07-29, `docs/research/decision-telemetry.md`), which is why most picks
were made by a [tie-break](#tie-break) rather than by the search. Reward
[calibration](#calibration) was tried against it and rejected; the current
answer is the [fitted evaluation](#fitted-evaluation) plus the
[decision telemetry](#decision-telemetry) re-measured on the current tip.

<a id="tie-break"></a>**Tie-break (root tie-break)** — a hand-written rule
that picks among root candidates the search considers tied: prefer more
material, don't attack for no damage, hold the instant, play the free land…
`ROOT_DECISION_MECHANISMS` (`convex/gre/ai/decisionTelemetry.ts`) lists 15
mechanisms: 2 structural (`mean-reward`, `material-tiebreak`) and 13 named
rules, FROZEN behind `ROOT_RULE_ALLOWLIST` (ADR 0124 §5, issue #3399). Each is
a correct local patch; together they are a hand-written policy. A blunder no
longer becomes a fourteenth rule: it becomes a [Verdict](#player-verdict),
the weights are re-fitted, and what the fit cannot satisfy is reported as a
missing evaluation term.

<a id="calibration"></a>**Calibration (margin → win probability)** — fitting,
on real self-play outcomes, how often a given margin actually ends in a win,
and using that curve as the [reward](#reward) instead of a hand-picked
constant (`MATERIAL_FULL = 500`). Stockfish's WDL model is the pattern. Tried
(issue #1929) and REJECTED on its own evidence
(`docs/research/reward-calibration.md`, ADR 0138): kept here so the idea is
not re-proposed as new.

<a id="fitted-evaluation"></a>**Fitted evaluation** — the
[evaluation](#evaluation)'s weights learned from player
[Verdicts](#player-verdict) (each Verdict yields Eval Pairs; the Weight Fit
moves the weights as little as possible to satisfy as many pairs as it can,
deterministically, and reports the pairs it cannot — ADR 0124, ADR 0128;
`bun run verdicts:promote`, `bun run bot:refit`). Linear, tiny, runs in the
browser. A network over the raw board stays out of scope (ADR 0143); learned
interactions over the term vector open only on ADR 0138's trigger.

<a id="card-value"></a>**Card value** — one card's worth in evaluation units:
_latent_ while in hand/library (potential), _realized_ once on the
battlefield. Derived from the card's own Effect Script through the
[valuers](#valuer); an explicit `aiValue` override exists for cards the
heuristic misjudges. A creature's body is its P/T and keywords on both faces
(discounted in hand), never its mana value: what a card costs is not what it
is worth (issue #11450). Code: `convex/gre/cardValue.ts`,
`convex/gre/creatureBody.ts`.

<a id="valuer"></a>**Valuer (OP_VALUERS)** — a per-Op function that turns one
Effect Script verb (`dealDamage`, `draw`, `destroy`, …) into value points and
feature tags, so a card's script can be priced with zero per-card knowledge.
Mirrors the interpreter's Op table and is coverage-guarded against it. Code:
`convex/gre/ai/opValuers.ts`.

<a id="beneficence"></a>**Beneficence** — per Op, whether the effect is a
_gift_ to its target, an _attack_ on it, or neutral — so the search knows
that Wild Growth on the opponent's land is a gift and Lightning Bolt on their
creature is not. Fails open to neutral, which is how unmarked Ops produce
"gifts". Code: `convex/gre/ai/beneficence.ts`.

<a id="aieffects"></a>**`aiEffects` (shadow script)** — for cards implemented
with imperative `resolve()` rather than an Effect Script: a valuation-only
script, never executed, that the same [valuers](#valuer) walk so the card is
not priced at the blind floor. Guarded catalogue-wide.

<a id="feature-basis"></a>**Feature basis** — the fixed list of dimensions a
card's value is expressed in (damage, card advantage, life swing, removal,
ramp, evasion, tempo, disruption, recursion, tokens, pump, protection). What a
[fitted evaluation](#fitted-evaluation) would put weights on. Code:
`convex/gre/ai/featureBasis.ts`.

<a id="generated-vector"></a>**Generated vector** — a second, much wider list
of inputs for the [evaluation](#evaluation) that nobody writes by hand (ADR
0186). Each column counts one class of thing the cards and the board already
declare — an Effect Script Op by where it sits on the card, a keyword, a card
type, a cost, mana, life, the step — per zone and per side (`self` / `opp`),
and is named after it: `op.dealDamage.spell.hand.self`. A few families read a
choice already written into the game instead of a zone (issue #11125): what an
object on the stack targets and which of its modes were chosen (`aim.*`,
`mode.*`), the source a prevention shield names (`shield.*`), the mana floating
in each pool (`mana.pool.*`) and the counters on permanents
(`counter.permanent.*`). The `cap.*` family counts the derived
[Capabilities](#capability-derived) each card enables or pays off
(`cap.land-enters.payoff.battlefield.self`), per zone and per side: the
seat's own hand, library, battlefield, graveyard and exile, the other side's
battlefield, graveyard and exile only. It has a column only for a row the
owner has admitted (`convex/gre/ai/capabilities/admitted.ts`, ADR 0192):
today the Lands goals, `land-enters` and `in-graveyard.land`, both sides,
`discard`, both sides, and the `in-graveyard` payoff for any card and for
creature cards. A pointer family reads the thing pointed at as the
card it is and ends in two sides, whose that thing is and whose the pointer is:
`aim.type.Creature.opp.self` is a creature of theirs my spell aims at. The
`status.*` family reads, the same way, each permanent that is tapped,
attacking or blocking, by status and by its side (issue #13347):
`status.kw.flying.attacking.self` is one of my attackers with flying, so
two declarations of attackers lead to two vectors. The `combat.*` family
says what the attack does (issue #13540), per side: the attackers' count,
total power and toughness, at a player or a planeswalker, exerted, enlisted;
the untapped creatures that could block and their power and toughness; and
the forecast of a declared attack before blocks, read off
`predictCombatOutcome`, the function the Evaluation prices. The `selfHarm.*`
family (issue #13881) says what a side's own permanents' "at the beginning of"
triggers take from it, one firing each: the damage and the life loss they aim
at their controller (Mana Crypt's 3 on a lost flip, Sulfuric Vortex's 2 on its
controller's upkeep), and `selfHarm.lifeLeft`, the side's life after both and after what its own objects on the stack are sure to take — a
tree splits on one column at a time, so the comparison with `life` is a
column of its own. The `leaving.*` grid (issue #13933) reads a permanent that
will leave the battlefield this turn whatever its controller does — lethal
combat damage from a block already declared (`declaredBlockOutcome`), or a
state-based action it already meets — as the card it is, by cause (`combat`,
`sba`) and side, INSTEAD of on the battlefield: sacrificing such a creature
leaves the battlefield columns as they were. `lostGame.<side>` (issue #13882)
is 1 on a side that has lost the game on the board read: a loss the engine
recorded, a loss condition the side already meets (0 or less life, a draw from
an empty library, ten poison counters), or its own object on the stack that is
sure to take its last life — after a land drop, the trigger that kills the
player still waits on the stack, and `life` still shows what it had. The columns come from
the Mechanics Registry, so a new Op has its columns without anyone adding
them; none names a card. The seat reads only what its own view of the game
shows: an opponent's hidden hand is a count. One family, `need.*`, is read
against a decklist (its Deck Knowledge): `need.*.self` against the seat's own,
`need.*.opp` against the other seat's where the level grants it (ADR 0192,
Amendment VI). On the `opp` side the hand is never read: hand and library are
one unseen set, every unseen copy costs what a library copy costs, and only a
search on a permanent that seat controls counts. Either side measures how many steps the
position is from what the deck's cards require of each other (the Urza lands
waiting for the other two; once its row is admitted, a card waiting for a
[Capability](#capability-derived) another one meets, met when that card is
in the zone the waiting card reads — or, for land cards in the graveyard, when
a land card lies there, the cards that put it there only setting how far it
is), and whether a search in hand or in play can fetch
a missing piece and be paid for now. A side with no Deck Knowledge reads zero. One
column, `mulligans.self`, counts the mulligans the seat has taken while its
opening hand is still being decided, so a first seven and the same seven after
two mulligans are two positions to the Playbook (ADR 0187). The
evaluation reads the vector as a **correction**, the `generated` term of its
breakdown: a weight table (column name → weight) times the counts, each
column's weight being what one unit is worth to the side it is counted on. The
Bot players face carries no table and never reads the vector. A table arrives
only through the `generated-vector` [search variant](#search-variant), which
hands the evaluation the committed table
(`generatedVector/committedWeights.ts`); that table ships empty, so under the
variant the term is computed and worth zero. The evaluation is handed no Deck
Knowledge, so at a leaf the `need` family reads zero. The Weight Fit can
price the columns as an experiment arm (`BLADE_FIT_GENERATED=1 bun run
fit:weights`): one more weight per column, pulled toward zero rather than
toward a prior, fitted beside the hand-written weights on the fit side of the
Verdicts only, and reported against the same fit without them — how many
weights stayed zero, the largest, the pairs the columns newly satisfy or break,
the Minimal Pairs as units. An optional pass (`BLADE_FIT_CARD_RESIDUAL=1`) fits
a capped Card Residual per card, zone and side, and only reports it. Nothing the
arm fits is written to a weight the Bot reads. Code:
`convex/gre/ai/generatedVector/`, `convex/gre/ai/verdicts/generatedFit.ts`.

<a id="capability-derived"></a>**Derived Capability** — a named property from
the Capability Registry (`convex/cards/capabilityRegistry.ts`) that a card
enables or pays off among the cards around it, tagged by a program instead
of by hand (ADR 0192). A Capability is a goal; goals come in families whose
variants are filters on the card the goal is about (Amendment I, point 4:
`in-graveyard` has `any`, `land` and `creature`), and a tag names the goal
as `<family>` or `<family>.<variant>` (`in-graveyard.land`). One rule per
family reads them all. The registry's older rows stay the draft Bot's stored
vocabulary, each mapped to the goal it is read as (`lands-in-graveyard` is
`in-graveyard.land`) or retired with its reason. The derivator reads a card's
structured definition — its types, its Effect Script Ops, its Trigger Heads —
never its name or text: a landfall trigger is the payoff of `land-enters`, a
card that makes a land enter beyond the turn's land drop its enabler (a basic
land does not). A trigger with no head is reported as
an unread shape, never guessed. It runs in memory once per definition, so the
Bot needs no table. `bun run capabilities:derive` writes the review file:
every tagged card, each rule's firing count, every unread shape. A row is
trusted only after the owner judges its Capability Sample: `bun run
capability:sample -- draw` writes 30 tagged and up to 30 nominated untagged
cards (nominated by the layer, a model and, where `TAGGER_ROWS` maps the
sample, the Scryfall Tagger tags) to `data/capability-samples/`, the Card Profiles tool's **Capability
Sample** filter walks them, and `capability:sample -- read` prints pass or
miss. Every judged card is a reviewed Card Capabilities row the derivator must
keep agreeing with (`reviewedRows.bot.test.ts`; the disagreements a passing
sample leaves are listed in `reviewedDisagreements.ts`). `bun run
capability:coverage` lists, on the Target decks, every need no
card of the deck meets, each with its cause (a missing row, an unread shape,
an unmigrated trigger, or genuinely uncovered). `bun run capability:goals`
counts, on real lists, the cards on each side of every goal: the reading owed
before a family is admitted. Code:
`convex/gre/ai/capabilities/`.

<a id="danger-clock"></a>**Danger clock** — each player's estimated turns to
death from the board as it stands; the evaluation rewards holding the faster
clock. The one term that looks past the [horizon](#horizon).

<a id="policy-value"></a>**Policy value** — the cheap one-ply score used inside
[rollouts](#rollout) to pick the next move, and the natural source of a
[prior](#prior) for the action space. A cast or an activation is read
resolved, with the triggers its resolution puts on the stack settled; a
RESPONSE is read at the same horizon as the `pass` beside it — the item that
pass would resolve (CR 117.4) is resolved in the response's leaf too (issue
#10992).
Code: `policyValue` / `policyProbeState` in `convex/gre/search.ts`.

## Measuring the Bot

<a id="test-position"></a><a id="blade-scenario"></a>**Test position**
(formerly _blade scenario_; the code still says `blade` until the mechanical
rename lands) — a [Verdict](#player-verdict) frozen into a test: the position,
a fixed seed, a fixed iteration budget and the move expected of the Bot, or
the move it must avoid. The lineage is the chess engine's EPD test position
(`bm` best move / `am` avoid move). The correctness FLOOR: every blunder seen
in play becomes one. Fixed iterations and seeds ⇒ the chosen move is
byte-identical on any machine. Code: `convex/gre/ai/blade/scenarios.ts` (entries) and `registry.ts`;
admission criterion ADR 0070. A position whose move generation leaves one move
decides nothing and is no test position: it goes in
`convex/gre/ai/__tests__/soleMoveBoards.helper.ts`, checked without a search. So
does one whose expectation accepts every root move: what it claims is which
moves are offered, and it goes in `candidateBoards.helper.ts` beside it.

<a id="known-failure"></a>**Known failure** — a test position the Bot gets
wrong today, listed in `convex/gre/ai/blade/knownFailures.ts` with the issue
that owns the fix. There is one tier, `must` (ADR 0070 Amendment I), and
`bun run test:blade` runs every entry: one off the list must pass, one on it
must fail, and the day it passes the test is red until the row is deleted.
Every test position is read by the weight fit, listed or not — by rule, never
by the [held-out](#held-out-agreement) hash — so the fit can never drift away
from a position the suite demands.

<a id="flip-census"></a>**Flip census** — a Bot experiment's proof that a
search variant breaks no test position: every entry run under the
variant (one ARM), compared with the base arm, and the **new reds** (green in
the base, red under the variant) counted with their seeds.
`bun run blade:census` runs one arm as a pool of workers over (entry, seed)
jobs, so its wall is the total work over the workers. `--variant <name>`,
`--match <regex>` / `--entries <file>`, `--iterations <n>` (a budget sweep),
`--fail-fast` (screening: an entry stops at its first red seed),
`--jobs <n>`, `--out <file>`; `--diff base.json variant.json` prints the
flips. Each arm (and `--merge`) also prints three readings, carried in its
JSON: correctness (red entries and rows), performance (the distributions of
search ms and ms per iteration, rows over `--threshold-ms`, default
`BRAIN_CONSULT_TIMEOUT_MS`) and saturation (rows green but over the threshold,
red under it), plus the arm's [rollout width](#rollout-width) when its rows
measured one. The entries are the tier's test positions and its
Lines (`GLOSSARY.md` § Line): a Line's job plays it at one seed, green when the seed follows
it to its end, and its row records each decision's search (the Line's move and
the pick among the root candidates, with visits and mean reward), so the arm
prints a `lines` block: per Line and budget, the seeds that play the first
move, those that reach the end, and the iterations per second of search.
Timing only reports — budgets stay iterations-only — and its ms
are a lab proxy for the trend, never a field figure. Off the owner's machines: the
[`blade-census`](github-pipeline.md#blade-census) workflow runs the same arm
on sixteen GitHub-hosted slices. Code: `scripts/blade-census.ts`,
`convex/gre/ai/blade/census.ts`.

<a id="authoring-probe"></a>**Authoring probe** — the check a NEW test
position passes before it is committed (issue #10631): is its answer clear, or
green only on the seeds it was written with? `bun run blade:probe <label>`
runs one entry and prints one table: the pass count over 20 wide
seeds (`--seeds N`) at half, the declared and double budget; the
[robustness audit](github-pipeline.md#blade-robustness)'s own verdict
(`ROBUST` / `NOISE-PINNED` / `WRONG`, its own seeds then the default and both
jittered weight vectors over seeds 0–9) with the deciding root mechanism of
every run; the same count under `--variant <name>`, so a discriminating pair
reads "base 20/20, variant 0/20" in one run; and the position's
[rollout width](#rollout-width). Its last line says whether the Bot plays it
reliably: `ROBUST` and at least 19 of 20 wide seeds at the declared budget. That
is not the [admission](#admission), which asks only what expert players would
answer: an entry the Bot misses at its own seeds is a
[known failure](#known-failure), never re-seeded until it passes. One entry
costs about half a minute at 400 iterations on seven workers. Code:
`scripts/blade-probe.ts`, `convex/gre/ai/blade/probe.ts`.

<a id="rollout-width"></a>**Rollout width** — how many candidates the
rollout's greedy policy probes per PROBING ply (a ply where it clones, applies
and evaluates every candidate; the epsilon draw and the forced pass probe
nothing), and the share of those plies that hold an attack or block
declaration. Read through a measurement seam (`setRolloutPlyRecorder` in
`convex/gre/search.ts`, `null` in production) by the census and the probe. A
narrow board leaves a change to how the search treats a WIDE ply thinly
tested: the blade's median was 2.2 candidates per probing ply against 5–8 on
late-game field boards (`docs/research/rollout-policy-cost.md` § 3). Code:
`convex/gre/ai/rolloutWidth.ts`.

<a id="admission"></a>**Admission** — a human's decision that a test position
joins `must`, made against the ADR 0070 criterion: ten expert players would all
give the same answer for the same reason, never merely "worse on average".
Tooling only
proposes. An **admission candidate** is a Verdict attested by 2 distinct people
(1 when that person is the owner), satisfied by the weight fit across 3
consecutive promotions, never contested, and picked correctly by the whole Bot
on 5 seeds — thresholds are configuration. A candidate whose pick is red is
REPORTED, never auto-filed. Not to be confused with
**promotion** (`verdicts:promote`), which is automatic and widens what the fit
reads: a promoted Verdict teaches the evaluation, an admitted one binds the
gate. Until the Prototype gate is read (ADR 0186 Decision 7, PRD issue
#10849), `verdicts:promote` refuses to run. New Verdicts go to the exam side
with `bun run verdicts:exam` instead, and no weight moves; once the lock holds a
Sealed Exam (`GLOSSARY.md`), they go there with `bun run verdicts:seal`.

<a id="player-verdict"></a>**Verdict (a player's)** — one player's answer to
one decision the Bot faced: the position, every legal candidate, the right
one. The unit of training data; definitions of the store, lock, attestation
and promotion around it live in `GLOSSARY.md`. Unrelated to the ladder's
[IMPROVEMENT / REGRESSION verdict](#verdict).

<a id="held-out-agreement"></a>**Held-out agreement** — the STRENGTH number,
the one meant to climb. Verdicts outside the two tiers are split once, by a
hash of the POSITION (so two judgements of one board fall on the same side):
80% the weight fit may read, 20% it never sees. Agreement is counted only on
the unseen side, because agreement on data the weights were fitted to is
inflated by memorisation and predicts nothing about a new position (the
held-out / test-set idea of any statistics text). Two counts: **eval
agreement** — the share of unseen eval pairs the evaluation alone orders as
the player did (no search, microseconds, printed by every promotion) — and
**pick agreement** — the share of unseen Verdicts where the whole Bot, search
included, picks the player's move (fixed iterations and seed; minutes, never
in a PR gate). Pick agreement is the strength number; the gap between the two
is what the search adds or costs. Always printed with `n` and per decision
class; under n = 100 it is indicative, never a claim. Since ADR 0186 Decision 7
the unseen side has two parts. The **hash side** is the 20% above. The **rule
side**, or exam side, is every Verdict the lock lists in `examIds`: every player
Verdict that `bun run verdicts:exam` took in while the Prototype gate is
unread, whatever its hash. Both counts read the whole exam and print
`n = total (hash side H, rule side R)`. The unseen side is
immutable: a held-out Verdict never migrates to the fit side, and one the
owner admits to `must` anyway leaves it for good and is counted as **burned**.
Where it stands: the Verdict Lock holds 188 Verdicts since the first
`verdicts:exam` (2026-11-27; fit side unchanged since the last promotion,
2026-10-03). The exam is n = 111 (hash side 24, rule side 87). Today's Bot
reads pick agreement 51/111 = 45.9% (hash side 15/24, rule side 36/87) and eval
agreement 367/449 = 81.7%. This is the baseline every later gate of PRD issue
#10849 is read against
(`docs/research/held-out-agreement-enlarged-exam-baseline.md`). No health or
nightly step runs it: the run is long and its per-class counts are still thin,
so an automated reading raises false alarms. Run it by
hand after each `verdicts:promote` or `verdicts:exam`, whose report ends by
saying so:
`bun run verdicts:pick-agreement` (about an hour at n = 111). It exits 0 only when every
held-out Verdict could be searched, so its printed block is paste-able as the
held-out receipt a strength claim owes.

<a id="beyond-budget"></a>**Beyond budget** — a test position the Bot solves
only with more search than a real game grants, recorded with _why_: too many
candidates at one decision, a payoff past the [horizon](#horizon), a
hidden-information coincidence, or a mis-valued subtree (`valuation`, for
which no budget passes — more search converges _away_). Each cause names a
missing piece of knowledge, not a shortage of compute.

<a id="minimal-pair"></a><a id="discriminating-pair"></a>**Minimal pair**
(formerly _discriminating pair_; the linguist's term, as in BLiMP) — two test
positions identical but for one card, asserting opposite answers ("casts
Dreadnought WITH an out" / "does NOT cast it without"). Only the pair proves
the Bot reads the consequence rather than always or never making the play.

<a id="positive-control"></a>**Positive / negative control** — a test position
that must trivially pass (plays its only land) or must still do the normal
thing after a pruning rule lands (still casts Damnation into a real board), so
a broken harness or an over-eager rule is caught.

<a id="ladder"></a>**Ladder** — an EXPERIMENT, no longer a metric (the strength
number is [held-out agreement](#held-out-agreement)): no change owes a run, no
pipeline starts one; by hand, on an idle machine, for a large claim only —
hours of the machine and a noise floor as wide as a placebo bought too
little. Paired bot-vs-bot games
where both seats play the same decks with the same shuffles and only the Brain
configuration differs by seat, then swapped. The decks cancel out; the
verdict is PAIRED — a McNemar-style interval over the two orientations of
each seed (issue #2779), not an independent-trials Wilson interval over raw
games — see [discordant pair](#discordant-pair). `bun run ladder`
(`scripts/ladder.ts`); output is an append-only JSONL that doubles as the
[calibration](#calibration) corpus.

<a id="discordant-pair"></a>**Discordant pair** — a ladder seed whose two
orientations agree on which AGENT won, not which deck: the candidate takes
both games (a sweep FOR) or drops both (a sweep AGAINST). Only discordant
pairs carry information about the candidate/control difference — a
**concordant** pair (1-1: the same deck wins regardless of who is driving it)
cancels identically under any true effect and is pure noise if folded into an
independent-trials estimate. The paired 95% interval is built from the
discordant count alone (`pairedAggregate`, `scripts/lib/ladder/verdict.ts`),
which is why it reads roughly 2x tighter than treating every game as an
independent trial, measured on the 2026-08-24 placebo corpus (issue #2779:
±2.00pp paired vs. ±3.75pp unpaired on the same 680 games). A seed whose
partner game is missing — a guard stop on one side, or a resumed/filtered run
that never played it — is an **excluded pair**: dropped from the paired
statistic and reported separately, never folded in as a half-pair.

<a id="control-candidate"></a>**Control / candidate** — the two Brain
configurations a ladder run compares: control = production defaults,
candidate = one named variant. A control-vs-control run is the **null run**
and measures the harness's noise floor (must straddle 50%).

<a id="search-variant"></a>**Search variant** — one named, knob-level change to
the search that the ladder can A/B (`SearchVariant`, registered in
`LADDER_VARIANTS`). A strength experiment = one knob + one engine consultation

- one registry entry. Code: `convex/gre/ai/searchVariant.ts`.

<a id="forced-guide"></a>**Forced guide** — the Ceiling gate's instrument
(ADR 0186): a [search variant](#search-variant) that, along a bound **Line**,
gives the Line's move the whole prior at every Bot decision of the Line, in
the tree and in the rollouts. The root pick stays the search's own. Two arms:
`forced-guide` (off the Line the rollouts keep their probing policy) and
`forced-guide-no-probes` (off the Line a rollout ply draws a move with no
1-ply probe). The blade's Line runner binds the Line at each decision
(`runBladeLine(line, variant)`, `BLADE_VARIANT=<arm>`). On any position that is
not a Line both arms run the production search unchanged. An experiment arm,
never shipped on.

<a id="pairing-registry"></a>**Pairing registry** — the curated deck pairs the
ladder plays, each tagged with the gameplay **dynamics** it exercises
(direct-damage, go-wide, discard, combo, …) — the coverage ledger. A change
claims strength on the dynamics it touches; a missing dynamic is added as a
row with the change that needs it. Code: `scripts/lib/ladder/pairings.ts`.
`bun run ladder --pairings deckA:deckB,...`, `--dynamics tag,...`, or
`--rung R0,R1,...` restricts a run to the matching subset of rows WITHOUT
renumbering them — seeds and `gameIndex` are always derived from a row's
index in the FULL registry (`scripts/lib/ladder/filter.ts`), so a filtered
run's records are exactly the matching subset of an unfiltered run's; the
header records the filter and `--resume` validates it (issue #2681). The three
flags are mutually exclusive — any 2-or-3-way combination fails
(`scripts/ladder.ts`).

<a id="rung"></a>**Environment rung** — a tier of the pairing registry ordered
by how much interaction the decks carry: R0 combat and racing (6 pairings),
R1 instant-speed interaction and repeatable abilities (8 pairings), R2 cube
archetypes with combos (3 pairings) — 17 rows total, all shipped (issue
#2689). A label for what a run exercised; no longer a sequence to climb.

<a id="smoke-decision"></a>**`smoke` / `decision` tier** — ladder sizes: smoke =
4 seeds per pairing (48 games, direction only), decision = 20 seeds (240
games, the verdict a PR may quote).

<a id="verdict"></a>**Verdict (IMPROVEMENT / REGRESSION / INCONCLUSIVE)** — the
ladder's mechanical conclusion from a 95% Wilson confidence interval on the
candidate's win rate: entirely above 50% (and no matchup entirely below) →
IMPROVEMENT; entirely below → REGRESSION; straddling → INCONCLUSIVE. Pasted
in the PR as the durable record. Code: `scripts/lib/ladder/verdict.ts`.

<a id="wilson"></a>**Wilson interval** — the confidence interval used for the
verdict; behaves sensibly at small sample sizes, unlike the naive ±1.96σ.

<a id="seed"></a>**Seed** — the number that fixes every random draw (shuffles,
determinizations, rollout randomness). Same seed ⇒ same game ⇒ reproducible
bug and reproducible test. Every random draw in the Bot goes through the
seeded stream (`makeRng`).

<a id="self-play"></a>**Self-play** — the Bot playing both seats. Useful for a
distribution (strength, calibration corpus), useless for explaining one bad
pick — a decision is debugged with one test position plus one unit test, never
a 200-game run.

<a id="decision-telemetry"></a>**Decision telemetry** — off-by-default
instrumentation recording, for every root pick, how it was decided (by the
search's mean reward, by the material tie-break, by a named rule) and by how
much. Code: `convex/gre/ai/decisionTelemetry.ts`; findings
`docs/research/decision-telemetry.md`.

<a id="decision-corpus"></a>**Decision corpus** — a reproducible batch of real
decisions (self-play games + test positions) run with telemetry on, to
measure a distribution rather than one verdict. Runner:
`src/lib/ai/selfplay/decisionCorpus.ts`.

<a id="decisiontrace"></a>**DecisionTrace** — what the Brain considered for one
move: every root candidate, its visits and mean reward, the evaluation
breakdown. Shown in the Debug panel; never affects the move.

## Naming the failure

<a id="blunder"></a>**Blunder** — a move outside the acceptable set in a
position where the gap is unambiguous and large. The class the `must` tier of
[test positions](#test-position) measures; "slightly worse on average" is not
a blunder — it shows up, if anywhere, as a lower
[held-out agreement](#held-out-agreement).

<a id="tie"></a>**Tie (rollout noise)** — two candidates whose rewards fall
inside the [indifference band](#indifference-band), so the pick depends on
which seed's rollouts happened to favour which. Reproduces on some seeds only.
The fix is never "tune the score": it is a missing axis that separates two
positions the evaluation sees as identical.

<a id="per-card-knowledge"></a>**Per-card knowledge** — a rule that names a
specific card ("don't cast Damnation on an empty board", "Splinter Twin +
Deceiver Exarch is a combo"). Rejected as a knowledge source since the first
map (`#1254`): the Bot learns from Op semantics and search, and a fix moves the
whole class of cards that share the shape.

<a id="dsl-semantic-layer"></a>**DSL semantic layer** — the collective name for
[valuers](#valuer), [beneficence](#beneficence), [feature basis](#feature-basis)
and [`aiEffects`](#aieffects): everything that lets the Brain price a card it
has never seen from the Effect Script that defines it.

---

## Where this vocabulary comes from

Map `#1254` (credible opponent: blade suite, choice nodes, valuers) and map
`#1892` (strength ceiling: telemetry, ladder, calibration, priors, fitted
eval); ADR 0015 (horizon), 0016 (choices), 0018 (evaluation), 0020 (timing),
0070 (blade admission), 0074 (authority); research
`docs/research/ismcts-choice-nodes.md`, `docs/research/decision-telemetry.md`
and `mcts-small-budget-strength.md` (branch `research/mcts-small-budget`).
Operating procedure for changing the Bot: `.claude/skills/bot-change/SKILL.md`.
