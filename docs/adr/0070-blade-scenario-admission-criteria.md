# Blade scenario admission: forced-loss fairness, declared budget, engine-real setup

Status: accepted (2026-07-23), amended by Amendment I (2026-12-29, issue
#13714): one tier, admission by what ten expert players would answer, a list of
known failures. Where a section below says otherwise, the Amendment rules.

The blade suite (ADR-adjacent: PRD #1423, issues #1427/#1434) is the correctness
metric for the bot. A metric is only worth the discipline around what may enter
it, so four rules govern admission. They are recorded here because each one
rejects the obvious alternative, and because every future entry copies them.

## 1. Fairness is by construction, not by margin

An entry qualifies as a blade only when the wrong move loses something **forced
by the rules** — a creature, the game. "Worse on average" does not qualify.

The rejected alternative was a numeric margin threshold read off the search
trace. It is circular: the margin is produced by the same evaluation the suite
exists to tune, so tuning the weights makes the fairness check and the scenario
pass together. A test that approves itself is not a metric.

Consequence: a `must` entry must be shown to **bite** — red before the fix it
guards, verified by inverting the fix, not merely observed green. An entry that
was never red is indistinguishable from a vacuous one.

Consequence: when the bot fails a position, the position's fairness is checked
first. A position that cannot be stated as "the forbidden move loses X by force"
without the words "probably" or "on average" is tightened or dropped — it is not
a licence to tune weights against noise.

## 2. The iteration budget is a realism constraint, not a CI cost knob

Production search runs at `DEFAULT_BUDGET = { iterations: 400 }`. Blade entries
declare their budget **before** the position is tuned, in the same order of
magnitude, and raising it is not a legitimate way to turn an entry green: a
position that passes only far above production describes a bot no player will
ever meet.

A position that needs more is recorded as `stretch` **with its cause
classified** — too many candidates at one decision, a payoff beyond the rollout
horizon, a hidden-information coincidence that rarely occurs in a determinized
world, or a subtree that is mis-valued outright (`"valuation"`, issue #1518;
unlike the other three, it names a position with no passing budget at all —
more search converges AWAY from the right move, so `passesAt` is omitted
rather than guessed). The classification is the point: each cause names a
missing piece of knowledge (priors, horizon, opponent model, valuation),
whereas "needs more iterations" names a compute shortfall that buying more
compute never fixes — linear depth against exponential branching.

Measured at authoring time: the charter Stifle position resolves correctly at
100 iterations across five seeds, so the constraint costs nothing on the
positions that belong in `must`.

## 3. Charter entries run K≥3 seeds

The suite's default is one seed. Charter entries override it: if the right move
is forced by the rules (rule 1), it must hold on any seed. Passing on one seed
and failing on another is evidence the position is not forced, or that the bot
is right by noise — and the response is to demote or tighten it, never to search
for the seed that passes.

## 4. Positions with a pending decision are reached through the real engine

Three of the four charter scenarios assert on a decision that does not exist at
the start of a position — a trigger on the stack, a live search-library choice,
a modal choice. `ScenarioSpec` cannot express any of them.

Two alternatives were rejected:

- **Extend `ScenarioSpec` with stack / pending-choice seeding.** It widens a
  shape shared with the Debug panel and the `debugScenarios` DB path, and worse:
  a hand-seeded stack can describe a state the engine could never produce. The
  bot would then be measured on a position that does not occur in play, which
  destroys the suite's claim to be a metric of real behaviour.
- **Hand-build the state per entry** (the shape the pre-existing
  `dreadnought-stifle.bot.test.ts` uses, whose comment admits it "mirrors
  `processPendingActionTriggers`"). A copy of engine logic does not diverge
  loudly; it diverges silently, which is the defect class this project has been
  bitten by repeatedly.

Chosen instead: an entry declares a small `setup` sequence executed with the
**real** engine functions (`collectTriggers` + `placeTriggersOnStack`,
`resolveTopOfStack`, the real activation path). Reachability holds by
construction, and the line that leads to the decision is visible in the diff.

The invariant that separates this from the copy approach: a setup step that
finds no purchase in the real engine **throws**. There is no fallback that
builds the state "as if" — a silent fallback would search a position other than
the one written.

## 5. Global evaluation weights are moved only under duress

No regression net exists for the bot's general strength: the blade suite is
small, the bot test suite asserts structure rather than play quality, and
self-play is not a reliable diagnostic here. Moving a global weight (`W_LIFE`,
`W_CLOCK`, `BLOCK_CAUTION_FRACTION`) to make one scenario pass is therefore an
unmeasurable change — it turns the entry green and says nothing about what it
cost everywhere else.

Preferred instead: add a term whose support is narrow enough to be **exactly
zero** in positions that do not exhibit the pattern, so it cannot degrade what
it does not touch, and can be unit-tested in isolation (pattern present →
non-zero; absent → zero). This mirrors the `staticEffects` + `applies`
discipline the GRE already uses: extend with a narrow predicate rather than
re-parametrize the general case. A global re-weight requires a demonstrated
forcing scenario and a written justification in the commit.

## Amendment I (2026-12-29, issue #13714): one tier, and a list of known failures

The owner's ruling. It replaces the rule of §1, the second paragraph of §2 and
the demotion of §3; the rest stands.

**What is admitted (§1).** An entry is admitted when ten expert players, given
the position, would all give the same answer for the same reason. That answer
comes from experience, knowledge of the game and its heuristics, so it need not
be forced by the rules: a creature or the game lost by force is one case of it,
not the definition. A position on which two of the ten could defend different
moves is not an entry. The answer is never read off the search's margin (§1's
rejected alternative stays rejected), and never off whether the Bot plays it.

**One tier.** `must` is the only one. The second, `stretch`, held the entries
the Bot was allowed to fail. A test allowed to fail has no use: nothing ran the
tier automatically, and three of its six claims about the budget were stale
with nobody noticing. The field stays on the entries with its single value.

**Known failures (§2).** An entry or a Line the Bot gets wrong today is a row of
`convex/gre/ai/blade/knownFailures.ts`: its label and the issue that owns the
fix. The one runner reads the list. An entry off it must pass. An entry on it
must fail, and when it passes the test is red until the row is deleted; a row
that names no entry is red too. So every entry runs in every Health run and no
claim can go stale. The cause of the failure (too many candidates, a payoff
beyond the horizon, a hidden-information coincidence, a mis-valued subtree) is
the issue's to record, not the entry's.

A known failure is not evidence that the Bot plays its cards: the card index,
the census's count of red entries and the robustness audit leave it out. A run
under a search variant or a Playbook does not judge the listed entries, since
the list claims what production does.

**What stays of §1–§3.** An entry that passes is still shown to bite, and an
entry that passes only far above the production budget is still not green: its
budget is not raised, it is a known failure. An entry that fails on some seeds
is either a position without one answer, and leaves, or a Bot that is right by
noise, and is a known failure: the runner calls an entry failed when any of its
seeds fails.

## Amendment II (2026-12-31, issue #13714): the reviewed set, and what an entry says

Every entry was read again under Amendment I. Of the 699, about half stayed, most
of them moved to the step where waiting loses; the others were rewritten or left.
Entries other changes added meanwhile were read the same way.

**Who judges an entry.** Four models read the position without the answer, each
on its own, and all four must give the same move for the same reason. A
position any of them contests goes to the owner, who rules it. Two moves that
are equally good make no entry, whatever the matcher accepts: the position is
changed until one of them is wrong.

**The lesson is written.** `moral` holds the one sentence a strong player would
draw from the position. Two entries with one moral are one too many, unless
they are the two halves of a pair, where the same scene asks for opposite plays.

**Plain answers are counted apart.** An entry any player would get right is a
floor. It stays, marked `obvious`, and a figure about how well the Bot plays
does not mix it with the rest.

**What tests the engine leaves.** A position whose only question is whether a
move is offered, paid for or priced is a test of that mechanism and not a
judgement: it lives in `candidateBoards.helper.ts`, `soleMoveBoards.helper.ts`
or `mechanismBoards.helper.ts`, runs with the unit tests, and enters no fit.
