# The Parallel Scenario pilot: twenty Rules of Engagement (issue #13805)

> **Dated:** 2026-12-21, Rome. Scenarios built and judged at `e8e6a831d4`,
> catalogue `7c5fe0edadceb60b`, prompt `judge-7`, model `claude-opus-5-5`,
> effort high. The rules, the scenarios and the admitted entries are private:
> the rule files in the Playbook repository (`rules/pilot-1/`, private PR 28, merge `c301473`), the entries
> on the owner's MacBook (`~/playbook-runs/parallel-pilot-1`). Only
> aggregates appear here.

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
