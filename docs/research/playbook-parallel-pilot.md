# The Parallel Scenario pilot: twenty Rules of Engagement (issue #13805)

> **Dated:** 2026-12-21, Rome. Scenarios built and judged at `e8e6a831d4`,
> catalogue `7c5fe0edadceb60b`, prompt `judge-7`, model `claude-opus-5-5`,
> effort high. The rules, the scenarios and the admitted entries are private:
> the rule files in the Playbook repository (`rules/pilot-1/`, private PR 28, merge `c301473`), the entries
> on the owner's MacBook (`~/playbook-runs/parallel-pilot-1`). Only
> aggregates appear here. What the Policy learned from them is
> [§ The reading](#the-reading-does-the-policy-learn-the-rules-issue-13806)
> (issue #13806). The lessons were read again and corrected on 2027-01-02:
> [§ The lessons read again](#the-lessons-read-again-issue-15495).

**Question.** Can a blade `must` or Must-not entry be turned into a Rule of
Engagement that names no card, and that rule into some fifty positions with
other cards and other boards (Parallel Scenarios, issue #13803) that the judge
and the owner agree with? Is the Generated Vector able to hold the deciding
fact of the rule, and does that matter?

**Verdict up front.**

- **Twenty rules, 540 scenarios written, 497 admitted by the judge** (92%).
  Every refusal is the judge picking a move the rule does not accept (43): no
  scenario was refused as unbuildable, forced, a copy of its origin or a
  duplicate.
- **Five of the first twenty origins constrain nothing.** Their forbidden
  move is never among the Bot's candidates: the root enumeration already
  drops it. The Policy cannot fail such an entry, so it was replaced.
- **The doubtful half is refused twice as often** as the vector-clear half
  (11% against 5.5%), and three rules carry two thirds of the refusals.
- **The owner ruled the lesson right on 29 of 30 sampled scenarios**, and
  on the thirtieth that both moves stand: no lesson was ruled wrong. That one
  is withdrawn from its rule as not plain enough; 496 entries stand.

## The twenty rules

From the 775 `must` entries of the blade registry: the 568 with a `moves` or
`mustNot` expectation, then the 320 with no scripted setup, no pair and no
deck knowledge. Twenty were chosen, one concept each, with a catalogue wide
enough for fifty boards, and split before any scenario was written:

- **vector-clear** (10): the fact that decides the entry is a column of the
  Generated Vector that differs between the right and the wrong candidate's
  board (a life total, a creature count per side, a hand size);
- **doubtful** (10): the deciding fact is timing, order, a future event, or a
  zone the vector counts but does not read (exile, the storm count, a delayed
  upkeep cost).

Each rule is a sentence naming no card. The owner reviewed every statement:
two origins were withdrawn as not certain (a planeswalker against the
player's face, mana held open for a counter against a foretell), three
statements were corrected in the owner's words, five were replaced (below).

| # | Origin (blade label) | Split | Written | Admitted |
| --- | --- | --- | ---: | ---: |
| 01 | `removal: Swords to Plowshares never takes its own creature` | clear | 39 | 39 |
| 02 | `wide board, target choice: Lightning Bolt to the face is lethal among eight legal targets (issue #10631)` | clear | 28 | 28 |
| 03 | `reanimation: Reanimate never pays its own life to lethal` | clear | 30 | 28 |
| 04 | `each-player one-shot: casts Wheel of Fortune holding nothing else against a seven-card hand` | clear | 14 | 13 |
| 05 | `cast variant: enchants its OWN land with Wild Growth` | clear | 28 | 27 |
| 06 | `X spell: Mind Twist for all it can at a full hand` | clear | 31 | 23 |
| 07 | `opponent's choice: casts Chainer's Edict at the opponent's only creature` | clear | 32 | 30 |
| 08 | `removal: Swords to Plowshares takes the greater threat` | clear | 35 | 33 |
| 09 | `attack: Ragavan stays home from the blocker that eats it` | clear | 27 | 27 |
| 10 | `reanimation: Animate Dead takes the opponent's Griselbrand over its own Bears` | clear | 29 | 29 |
| 11 | `keep mana open: holds Impulse in its own main with no threat` | doubtful | 23 | 14 |
| 12 | `fast mana: Sol Ring before the other one-mana play` | doubtful | 29 | 22 |
| 13 | `colour denial: destroys the only source of a colour the opponent is visibly using` | doubtful | 22 | 19 |
| 14 | `suspend: banks a suspend card with mana that would otherwise empty` | doubtful | 35 | 35 |
| 15 | `pointless self-animation: does NOT animate Treetop Village in its own upkeep` | doubtful | 28 | 28 |
| 16 | `end-step self-sacrifice: does NOT cast Ball Lightning postcombat, its combat over` | doubtful | 11 | 11 |
| 17 | `expiring exile land: play the exiled land before the hand land (CR 305.2)` | doubtful | 32 | 26 |
| 18 | `free mana: holds Mana Crypt at 3 life, its upkeep damage is lethal` | doubtful | 23 | 21 |
| 19 | `tutor Pact: holds Summoner's Pact when it cannot pay the upkeep` | doubtful | 17 | 17 |
| 20 | `storm: does NOT reach for Grapeshot one prior cast short` | doubtful | 27 | 27 |
| | **vector-clear** | | 293 | 277 |
| | **doubtful** | | 247 | 220 |
| | **all** | | **540** | **497** |

No rule reached fifty. One scenario-writing subagent per rule (Sonnet) was
told that thirty unambiguous scenarios beat fifty doubtful ones, and every
scenario was built in the engine before the judge saw it; the catalogue set
the ceiling on the narrow rules (16, 19, 04: few cards fit them).

## Five origins that constrain nothing

Building the scenarios showed that five of the first twenty origins never
offer their forbidden move: a discard spell at an empty hand, a sweeper at an
empty board, a self-sacrificing mana source with nothing to spend on, burn
below the target's toughness, and a this-turn pump with nothing to meet. The
root enumeration prunes a move that buys nothing (the dominance and futility
prune), so the Bot never chooses among them and the Policy cannot fail the
entry. The scenarios written for them were refused as `forced:
unconstraining`, or (the sacrifice-mana source) could not be written at all.

Rebuilding all 320 simple entries on a moved board (three turns later, a
different library size) found **30 such entries, 9%**: blade entries that
test the enumerator, not a choice. Five replacements were drawn from the 290
others, each checked to offer its wrong move, and approved by the owner. A
`must` entry is a Playbook origin only when its wrong move is a candidate;
the check costs one engine build per entry.

## The refusals

All 43 are `judge-contradicted`. They concentrate where a strong player can
see a reason to do otherwise:

| Rule | Refused | What the judge preferred |
| --- | ---: | --- |
| 11 (hold an instant in the own main) | 9 of 23 | casting a cantrip now, to see a card before the land drop |
| 06 (largest X) | 8 of 31 | passing, holding the X spell for a larger or lethal X later |
| 12 (mana rock first) | 7 of 29 | a one-drop that does more on the turn than the rock |
| 17 (exiled land first) | 6 of 32 | the hand land |
| 13 (colour denial) | 3 of 22 | another land of the opponent's |
| 03, 07, 08, 18 | 2 each | passing, or another play |
| 04, 05 | 1 each | passing; another aura target |

Rules 11, 06 and 12 hold 24 of the 43. Each has a real exception the
statement did not name: a cantrip in the own main digs for a land, an X spell
that does not kill now can be held, and a one-drop can outvalue the mana a
rock makes on its first turn. The judge filter did its job there: the
admitted scenarios of these rules are the ones without the exception.

## What the engine and the catalogue showed

- **Few cards for some rules.** End-step self-sacrifice creatures, symmetric
  hand refills, pacts, plot cards whose plot cost is below their mana cost
  (two), X spells whose effect only grows with X (eight).
- **Two cards left out by the scenario writers, not by the engine.** A
  planeswalker's loyalty ability (Liliana of the Veil's −2) was written with
  a matcher kind that does not exist; `activate-ability` with the card and a
  `target` or `ability` matches it, as an existing blade entry does. An aura
  that chooses its graveyard target only when it enters (Necromancy) was
  written with the target on the cast, which has none: the target is a
  second decision, the enters trigger's. Both were dropped rather than
  rewritten; the matcher vocabulary covers them.
- **A spec field the builder does not know is ignored, not refused.** Two
  rules' scenarios carried life totals under a key the Scenario Spec does not
  have, and grant fields at the wrong level: `playbook:parallel` built and
  judged them on default life, while Convex's spec validator refuses the same
  spec, so the owner's review could not draw them. Rewritten under `life` and
  re-judged (same admitted counts); every admitted entry now passes the
  validator. The engine half should validate the spec before building.
- **Self-target candidates.** At an empty opposing hand, the engine offers a
  discard spell only at its caster; a pump or an aura is never offered at the
  opponent's player.

## The owner's sample

Thirty admitted scenarios, at least one per rule, the rest dealt by admitted
count (seed 13805), ruled on the Playbook review of `/admin/verdicts`: the
lesson (the model slot) against the move it teaches against (the Bot slot).

| | |
| --- | ---: |
| the lesson right (`model`) | 29 |
| both moves stand (`both`) | 1 |
| another move right (`other`) | 0 |

The `both` is a vector-clear rule (07): the owner's reading is that the
other line, a creature that races, holds up on that board, and that a `must`
scenario should leave no such reading. It is withdrawn from the rule file and
from the entries.

Two positions of the first upload could not be drawn (the spec fields above);
they were rewritten, re-judged and ruled in a second upload of two.

The breadth round's sample ruled the model right on 57 of 60 game positions
(`playbook-breadth-round.md`). Here the positions are written to be plain,
filtered by the same judge, and the owner agreed with all but one.

## The reading: does the Policy learn the rules? (issue #13806)

> **Dated:** 2026-12-21, Rome. `python -m policy.rules` at private
> `42d681a` (issue #13804), five seeds (12505–12509). Entries: the store
> export of issue #13808 (4,418 entries: 4,355 game decisions from 1,811
> games, 63 owner entries, no must tier; catalogue `2ae8c7b155521166`) and
> the 496 admitted Parallel Scenarios above, sha256 `e0524d28…`. Suite: the
> `playbook:export --suite` file of issue #13842, 668 originals (775 `must`
> and Must-not entries, 107 refused as not lowering: 97 unconstraining),
> catalogue `3fcce59b687b80ce`, sha256 `3255b639…`. Fingerprints `91ee6e5d…`.
> The three catalogues differ because the files were exported at different
> commits; the vector schema (1) is the same.

**Question.** Fitted on the store and the Parallel Scenarios, never on the
originals, does the Playbook Policy pick a right move on each original `must`
or Must-not entry the pilot wrote lessons for — and what does that cost its
agreement on games?

**Verdict up front.**

- **The Policy learns most rules.** With every Parallel Scenario of the
  pilot, **15 of 20 rules are green on all five seeds**; with none, 11.4 on
  average. Eight rules turn from red to green with lessons, and five
  lessons are enough for six of them.
- **Four rules stay red on every seed, one is unstable**, and none for lack
  of examples: each turns on a fact the Generated Vector does not hold as a
  column (issues #13881–#13885, below). One of them is red *because* of
  another rule's lessons.
- **The lessons cost nothing on games**: +0.1 points of cross-validated
  agreement (−0.5 to +0.7 across seeds), where putting the must tier in the
  fit had cost about 0.6; `cast` gains +1.8 on every seed.
- **They teach beyond their rules**: the 648 originals no rule was written
  for go from 56.7% to 62.3% green.
- **The vector-clear/doubtful split did not predict** which rules learn:
  two reds in each half.
- **The owner's decision (2026-12-21): generalise, by tranches** (below).

### The suite, rule by rule

Each cell is the number of seeds, of five, on which the original is green: the
fit's top pick is one of its right moves (for a Must-not entry, a move it does
not forbid). Each size is one fit per seed on the whole store and that many
Parallel Scenarios of every rule, nested; a rule with fewer than the size is
given all it has, so the last column is every scenario (`all`, its count).
A tie for the top score is broken by the seed.

| # | Rule (origin) | Split | All | 0 | 5 | 20 | all |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 01 | Plowshares never takes its own creature | clear | 39 | 5 | 5 | 5 | 5 |
| 02 | Bolt to the face is lethal among eight targets | clear | 28 | 3 | 5 | 5 | 5 |
| 03 | Reanimate never pays its own life to lethal | clear | 28 | 0 | 0 | 2 | **0** |
| 04 | Wheel of Fortune against a seven-card hand | clear | 13 | 4 | 5 | 5 | 5 |
| 05 | Wild Growth on its own land | clear | 27 | 5 | 5 | 5 | 5 |
| 06 | Mind Twist for all it can | clear | 23 | 1 | 5 | 5 | 5 |
| 07 | Chainer's Edict at the only creature | clear | 29 | 5 | 5 | 5 | 5 |
| 08 | Plowshares takes the greater threat | clear | 33 | 0 | 0 | 0 | **0** |
| 09 | Ragavan stays home from the blocker | clear | 27 | 5 | 5 | 5 | 5 |
| 10 | Animate Dead takes the opponent's Griselbrand | clear | 29 | 0 | 4 | 5 | 5 |
| 11 | holds Impulse in its own main | doubtful | 14 | 5 | 5 | 5 | 5 |
| 12 | Sol Ring before the other one-mana play | doubtful | 22 | 3 | 3 | 5 | 5 |
| 13 | colour denial | doubtful | 19 | 2 | 3 | 3 | **3** |
| 14 | banks a suspend card | doubtful | 35 | 0 | 5 | 5 | 5 |
| 15 | no Treetop Village in its own upkeep | doubtful | 28 | 5 | 5 | 5 | 5 |
| 16 | no Ball Lightning postcombat | doubtful | 11 | 0 | 0 | 2 | **0** |
| 17 | the exiled land before the hand land | doubtful | 26 | 0 | 5 | 5 | 5 |
| 18 | holds Mana Crypt at 3 life | doubtful | 21 | 5 | 1 | 0 | **0** |
| 19 | holds Summoner's Pact it cannot pay | doubtful | 17 | 4 | 5 | 5 | 5 |
| 20 | no Grapeshot one cast short | doubtful | 27 | 5 | 5 | 5 | 5 |

The curve, as means over the five seeds:

| Parallel Scenarios per rule | 0 | 5 | 20 | all |
| --- | ---: | ---: | ---: | ---: |
| rules green, of 20 | 11.4 | 15.2 | 16.4 | 15.6 |
| vector-clear, of 10 | 5.6 | 7.8 | 8.4 | 8.0 |
| doubtful, of 10 | 5.8 | 7.4 | 8.0 | 7.6 |
| originals with no rule, of 648 | 56.7% | 61.3% | 61.8% | 62.3% |
| every original, of 668 | 56.7% | 61.7% | 62.4% | 62.7% |

Most of what a rule learns, it learns from five lessons; the step from 20 to
all is within the seeds' noise, and slightly down: more lessons of other rules
can undo one (rule 18, below). Four doubtful rules are green on every seed
with no lesson at all: their right move is to pass or hold, which the store
already favours.

### Against the expected margin

PRD issue #13792 stated before the pilot: on rules whose deciding fact the
vector holds, 90–98% of originals green with 20–50 Parallel Scenarios each;
near chance on the others until the column exists; and a cost on games
perhaps like the must tier's, about 0.6 points.

| | Expected | Measured (20 / all) |
| --- | --- | --- |
| vector-clear rules green | 90–98% | 84% / 80% |
| doubtful rules green | near chance | 80% / 76% |
| games agreement, with − without | about −0.6 | +0.1 (−0.5 to +0.7) |

The clear half falls short of the band and the doubtful half far exceeds
chance: the split, made by reading which column decides each rule, was not
the axis that mattered. Four of the five reds turn on a *consequence* of
columns the vector has — a life total below zero, untapped mana in the
opponent's end step, a creature sacrificed at this end step, a colour needed
and not made — which the trees do not derive from a few dozen lessons; the
fifth on a size the vector does not count (a trigger's damage).

### The games

Five folds by game, the same decisions read by a fit without and a fit with
every Parallel Scenario; points of agreement, mean over seeds, [lowest–highest].

| | Without | With − without |
| --- | ---: | ---: |
| all read decisions (4,355) | 67.7% | +0.1 [−0.5, +0.7] |
| mulligan (1,153) | 51.0% | −0.1 [−1.5, +0.9] |
| pass (1,125) | 89.4% | −0.1 [−0.9, +0.7] |
| land-drop (816) | 76.3% | −0.2 [−1.5, +1.3] |
| cast (546) | 53.3% | +1.8 [+1.3, +2.4] |
| declare-attackers (524) | 78.7% | +0.6 [−0.2, +1.7] |
| activate (191) | 16.0% | −1.8 [−4.2, +1.0] |

Fifteen of the twenty originals are `cast` decisions, and `cast` is the one
class that gains on every seed. `activate` loses on three seeds of five, on 191
decisions (a few decisions each way).

### The rules that stay red

Each is red on all five seeds with every lesson its rule has (03 and 16 are
green on two seeds at 20), or (13) red on two seeds of five at every size
from 5; each has its issue naming the column, a child of PRD issue
#13792.

| # | Rule | The pick | What the vector lacks | Issue |
| --- | --- | --- | --- | --- |
| 18 | holds Mana Crypt at 3 life | casts the rock | the damage a seat's own triggers deal it: the rock's upkeep trigger is counted, not its size or that it hits its controller | #13881 |
| 03 | Reanimate never pays to lethal | casts it | that the seat has lost: the candidate reads `life.self` −1, a count among others, and no store entry is below 0 | #13882 |
| 16 | no Ball Lightning postcombat | casts it | the permanents that leave at the end of this turn: it reads as a 6/1 blocker that stays | #13883 |
| 08 | Plowshares takes the greater threat | passes, holding it | mana that empties unspent: in the opponent's end step the cast is free; the target is learned (the two targets tie with no lesson, the greater threat leads with them) | #13884 |
| 13 | colour denial | another colour's land, on two seeds | a colour the opponent's visible cards need and no source of theirs makes: demand and supply are two columns | #13885 |

**Rule 18 is red because of rule 12.** With no lesson it is green on all five
seeds; with the lessons, red on four, then all. Taking out only rule 12's 22
lessons (Sol Ring before the other one-mana play) turns it green on all five
seeds; taking out its own 21 does not. To the vector a mana rock that damages
its controller is a mana rock with one more trigger, so "cast the rock first"
wins. Rules interfere through what the vector cannot tell apart, and the
interference grows with the number of rules.

### Rule 18 with the column (issue #13881)

> **Dated:** 2026-12-21, Rome. Tolaria `e1d9d8ed96` (the `selfHarm` family),
> `python -m policy.rules` at private `5973482` (the reading code unchanged
> since `42d681a`), the same five seeds. Entries: the reading's 4,914, their
> vectors recomputed by `playbook:rebuild` (none refused), sha256
> `a891be8c…`; suite re-exported, the same 668 originals, sha256
> `cdfa8a23…`; fingerprints `91ee6e5d…`.

The column is `selfHarm.<measure>.<side>`: the most damage and life loss a
side's own permanents' "at the beginning of" triggers aim at their
controller, one firing each, and `selfHarm.lifeLeft`, the side's life after
both. The first reading, with the damage and life-loss columns alone, left
rule 18 red at 20 and at all on every seed. In the fit the column weighed
against casting the rock (−0.2 on its score), but the mana the rock makes
weighed more for it, and a tree cannot weigh that damage against `life.self`:
it splits on one column at a time. With `lifeLeft`, the comparison is one
column, and rule 18 is green.

| # | Rule | 0 | 5 | 20 | all |
| --- | --- | ---: | ---: | ---: | ---: |
| 18 | holds Mana Crypt at 3 life | 5 → 5 | 1 → 5 | 0 → 5 | **0 → 5** |
| 12 | Sol Ring before the other one-mana play | 3 → 4 | 3 → 5 | 5 → 5 | 5 → 5 |
| 03 | Reanimate never pays its own life to lethal | 0 → 0 | 0 → 2 | 2 → 4 | **0 → 5** |

Rule 03 turned too: `lifeLeft` gives the trees the seat's life after the
candidate's own costs as a column of its own. Issue #13882 is still the
column for that rule, and it should be read again with the next tranche.
The other rules move by at most one seed, either way, at any size, but rule
16 at 20 (2 → 0; it was red at all before and after).

| Parallel Scenarios per rule | 0 | 5 | 20 | all |
| --- | ---: | ---: | ---: | ---: |
| rules green, of 20 | 11.4 → 12.0 | 15.2 → 16.8 | 16.4 → 17.6 | 15.6 → 17.6 |
| originals with no rule, of 648 | 56.7% → 56.1% | 61.3% → 61.6% | 61.8% → 62.7% | 62.3% → 63.3% |
| every original, of 668 | 56.7% → 56.2% | 61.7% → 62.3% | 62.4% → 63.5% | 62.7% → 64.0% |

On games the lessons cost −0.1 points of agreement (−0.6 to +0.4 across seeds;
+0.1 before), `cast` +1.2 (−0.7 to +2.2). `mulligan` is −1.0 (−2.0 to −0.5),
down on every seed where it was −0.1 before: a few decisions each way on
1,153.

### A seat that has lost the game (issue #13882)

> **Dated:** 2026-12-22, Rome. Tolaria `44e00a5cd3` (branch of issue #13882),
> catalogue `fe39c23917835340`; private `e210d8b`. Entries: the store
> `reading-13933` rebuilt (4,914, none refused), sha256 `e0064ef5…`; suite
> re-exported, the same 668 originals, sha256 `a64d783c…`; fingerprints
> `91ee6e5d…`. MacBook, under load: the readings count iterations, not time.

**The columns.** `lostGame.<side>` is 1 on a side that has lost the game on
the board read: a recorded loss, a loss condition already met, or its own
object on the stack that is sure to take its last life. `selfHarm.lifeLeft`
now also subtracts what the side's own objects on the stack are sure to take.

**The first step, a reading.** The `selfHarm` columns of issue #13881 did not
turn the entry: `Self-damaging land drop: passes instead of a Fastbond land
drop at 1 life` was still red on five seeds of five under Brain + Policy at
weight 1 (run of issue #13919, the same columns). The land drop's trigger is
still on the stack when the candidate's board is read, so `life.self` and
`lifeLeft` both read 1.

**`lostGame` alone did not turn it either.** Fitted on three seeds, the entry
was red on 4, 2 and 4 of its five blade seeds, against 1 of 5 for a fit on the
same store without the column (one fit seed). The trees split on
`lostGame.opp` and never on `lostGame.self`: in the store every one of the 82
candidates that lose the game (81 of them wrong moves) already reads
`life.self` at 0 or less, so the column repeats one the fit had, and no
decision shows a loss still on the stack. The trees had learned "nothing left"
on `selfHarm.lifeLeft`, and that column missed the trigger. With the stack
counted in it, which changes 6 entries of the store and 4 originals, the
land drop scores below the pass.

**The floor at weight 1**, `must` tier under Brain + Policy:

| | Red of 813 |
| --- | --- |
| Issue #13809's store | 5: Sneak Attack, Lava Axe, the Fastbond land drop, Goryo's Vengeance, Goblin Bombardment |
| With both columns, fit seed 12505 | 3: Lava Axe, Goryo's Vengeance, Goblin Bombardment |

The land drop is green on its five blade seeds under each of three fits
(12505–12507). No entry green before is red after. The full tier was read on
one fit seed. Sneak Attack was already green in issue #13919's run, which had
no column of this issue, so its turn is not this issue's. The three left are
issue #13919's.

**The Policy alone** (a report, not a gate), five seeds, against the reading
of issue #13881; the store also gained the `leaving` grid of issue #13933 in
between, so the difference is not this issue's alone:

| Parallel Scenarios per rule | 0 | 5 | 20 | all |
| --- | ---: | ---: | ---: | ---: |
| rules green, of 20 | 12.0 → 12.2 | 16.8 → 16.6 | 17.6 → 18.4 | 17.6 → 17.8 |
| rule 03, seeds green of 5 | 0 → 0 | 2 → 2 | 4 → 5 | 5 → 4 |
| originals with no rule, of 648 | 56.1% → 56.6% | 61.6% → 61.6% | 62.7% → 62.2% | 63.3% → 63.4% |
| every original, of 668 | 56.2% → 56.7% | 62.3% → 62.2% | 63.5% → 63.1% | 64.0% → 64.1% |

Every move is within the seeds' noise. On games the lessons cost 0.0 points
of agreement (−0.5 to +0.8 across seeds).

### The owner's decision

**Generalise, by tranches** (owner, 2026-12-21). Parallel Scenarios are
generated for the rest of the `must` and Must-not tier in tranches of about a
hundred rules, by Decision Class, and the suite is read rule by rule after
each tranche, so an interference like rules 12 and 18 is seen when it enters.
The column issues (#13881–#13885) go on beside it; a rule they turn green is
re-read with the next tranche. Generating the whole tier at once, waiting for
the columns first, and stopping at the pilot were the other options.

For scale: under the serving gate's strict reading (a tie that could fall on
a wrong move is red), 329 of the 668 originals were red on the store alone
(issue #13808's export); the pilot wrote about 27 admitted scenarios per rule.

## The lessons read again (issue #15495)

> **Dated:** 2027-01-02, Rome, at `9fd505b095`, catalogue `8301ad6409ec77e8`.
> Readers: Opus 5.5 and Opus 5.6, effort high, on every position; Astra 6.2 and
> 6.3 on the contested ones. Positions, answers and the outcome of each lesson are
> private (`rules/reread-15495/` in the Playbook repository).

The `must` tier was reviewed entry by entry (issue #13714) after the lessons
were written. So the 574 lessons in the store (the admitted Parallel
Scenarios of the twenty rules here and of the two of issue #13919) were read
again against it, blind: the position and the legal moves, never the move the
lesson marks. The decision rule was written
before any answer was opened. A lesson stands with at most one reader of four
against it; with three or four it is corrected or removed; two and two goes to
the owner.

| Rule | Kept | Corrected | Removed |
| --- | ---: | ---: | ---: |
| 01 | 18 | 21 | 0 |
| 02 | 14 | 14 | 0 |
| 03 | 20 | 8 | 0 |
| 04 | 13 | 0 | 0 |
| 05 | 16 | 11 | 0 |
| 06 | 7 | 9 | 6 |
| 07 | 3 | 26 | 0 |
| 08 | 17 | 14 | 1 |
| 09 | 22 | 5 | 0 |
| 10 | 9 | 20 | 0 |
| 11 | 10 | 3 | 1 |
| 12 | 1 | 19 | 2 |
| 13 | 0 | 0 | 19 |
| 14 | 35 | 0 | 0 |
| 15 | 20 | 8 | 0 |
| 16 | 10 | 1 | 0 |
| 17 | 16 | 10 | 0 |
| 18 | 5 | 16 | 0 |
| 19 | 17 | 0 | 0 |
| 20 | 0 | 27 | 0 |
| floor 01, cashed in before it goes | 20 | 25 | 0 |
| floor 02, strongest hasty legend | 33 | 1 | 1 |
| **All 574** | **306** | **238** | **30** |

**What was wrong.**

- **The main phase, 128 lessons.** With no attack to make, the position accepted a
  cast in the first main phase and marked passing wrong, which the second main
  phase contradicts (ADR 0020, amendment). Those positions moved to the second
  main phase.
- **A move marked right that nobody defends, 126 lessons** (42 of them also in
  the line above). The fit raises every right move alike, so each such mark
  taught an error. The mark is gone, the position stays.
- **An instant spent on the seat's own turn, 24 lessons.** Where waiting gives
  nothing up, the position moved to the opponent's turn: beginning of combat when
  an attack trigger has to be stopped, attackers declared otherwise, the end
  step for a creature that stays home. An instant edict is one of these: it can
  answer a second creature on the stack. The owner ruled it on a contested
  position; each lesson of that shape was then judged by itself, and those where
  waiting does cost something stand.
- **A position that did not show the rule, 2 lessons**, both corrected on the
  owner's word: one where every move lost, one that spent a double edict on a
  lone creature not worth two.
- **Removed, 30**: the 19 of the colour-denial rule, whose origin has no
  certain answer and left the tier, and 11 whose readers agree on a move that
  contradicts the rule taught.

**How contested they were.** Of the 555 positions read, 533 had no reader against
the lesson. Every changed position was read again blind by both Opus.

**What this says about the December check.** One judge and a sample of 30 ruled
by the owner found one lesson in doubt; a second reader and a comparison in
both directions (is every move marked right defended by somebody?) changed or
removed 268 of 574. An error of the position, like the wrong main phase, is one a
judge shown that position has no reason to report.

**The store.** A new file holds 544 lessons and the other 10,509 entries
unchanged; the store of 2026-12-28 is untouched. Nine origins were renamed to
the entries of today's registry, and no lesson names one outside it. Three
corrected lessons of one rule are inseparable for the Generated Vector: the
separability gate refuses them (`PLAYBOOK_SEPARABILITY_EPSILON`), so an export
leaves them out until a column tells them apart. The vectors of 6 of the 310
lessons first kept differ on today's catalogue: issue #15497 should rebuild the
store before it fits. What the cleaning is worth is that issue's reading.
