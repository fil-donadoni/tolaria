# The Census gate: what the generated vector tells apart, with no fit (issue #10857, ADR 0186)

> **Measured at** `5b0332568` (2026-11-27), on the fit side of the committed
> corpus: 544 of 568 Verdicts, 629 Eval Pairs. The exam side was dropped
> before a single position was rebuilt and is not read here. Re-run before
> quoting a number.

**Question.** ADR 0186 grows the Evaluation a generated vector — unit counts
read from what card definitions and the board declare (issue #10853), plus
the deck-relative need family (issue #10856). Its first gate asks, before
anything is fitted: of the Eval Pairs the Evaluation reads as ONE board today
(BLIND: same fittable basis, same terms, same policy value), how many does the
generated vector give different vectors to?

**Pass rule, registered in issue #10857 before measuring:** the generated
vector gives different vectors to at least half of the blind pairs that are
not vacuous (two copies of one card, read by the interchangeability keyer).

**Verdict up front: FAIL, 13 of 29, two short of 15.** No blind pair is
vacuous, so the denominator is all 29. 16 stay blind, and 11 of those are one
shape: a choice written onto an object still on the stack — a target or a
mode — which the settled 1-ply probe leaves unresolved and which no column of
either vector reads.

## The command

```
BLADE_COVERAGE_GENERATED=1 BLADE_COVERAGE_OUT=<path>.txt \
  bunx vitest run --config vitest.blade.config.ts --reporter=default \
  convex/gre/ai/blade/__tests__/verdict-coverage.spec.ts
```

The runner reads the committed corpus (`committedVerdictCorpus`), keeps the
Verdicts `verdictSidesOf` puts on the fit side, builds the Eval Pairs at the
committed weights, reads each pair's two settled boards through the generated
vector (`generatedVector/pairReadings.ts`), and counts with
`verdicts/generatedCoverage.ts`. Nothing is fitted; "satisfied" stays the
current weights' and is not re-read.

## The census

`a→b` is the count under the current vector, then under current + generated.
`separated` is a pair blind today, not vacuous, with different generated
vectors.

```
corpus: fit side only — 544 of 568 verdicts, 629 pairs (exam side not read)
columns: current→current+generated (blind, contra, addressable)
class               pairs  viol    blind   contra  addressable  vacuous  separated
land-drop              67    24      4→1      6→4        14→19        0          3
cast                  192    26      4→1      7→3        15→22        0          3
activate               88    16      2→1     12→1         2→14        0          1
declare-attackers      52     8      0→0      8→6          0→2        0          0
declare-blockers       91     0      0→0      0→0          0→0        0          0
targeting              21     3      3→3      0→0          0→0        0          0
resolution-choice      45    16     15→9      1→1          0→6        0          6
optional-payment        7     1      0→0      1→1          0→0        0          0
pass                   66    11      1→1      5→4          5→6        0          0
TOTAL                 629   105    29→16    40→20        36→69        0         13

pass rule: separated ≥ ceil(non-vacuous blind / 2) — 13 ≥ 15 of 29: FAIL
```

- **Blind 29 → 16.** The rule's number: 13 separated.
- **Contradictory 40 → 20.** Not the rule's question, and the larger move:
  half the anti-parallel couples are anti-parallel only over the 36-term
  basis. `activate` goes 12 → 1.
- **Addressable 36 → 69.** What a fit over the wider vector could buy, at
  most. It is a ceiling, not a claim: nothing was fitted, and a wide vector
  fitted on 629 pairs is the overfitting ADR 0186's later gates exist to
  measure.

## The 16 that stay blind, and what a player would name

| class             | Verdict (`registry:` unless noted)                                               | the difference a player names                                      |
| ----------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| land-drop         | store `v1-b0d59688…`: "play Brushland" over "play Brushland"                     | none — one copy was drawn this turn (the keyer fails closed on it) |
| cast              | storm: casts Tendrils of Agony when the count is lethal                          | whose life the drain takes (the spell's target, on the stack)      |
| activate          | ability variant: fateseals atop the OPPONENT's library, never its own            | whose library the +2 looks at (the ability's target, on the stack) |
| targeting         | kicker: Sowing Mycospawn's kicked exile never takes its own land (Plains/Forest) | whose land is exiled (the trigger's target, on the stack)          |
| targeting         | the same, Plains over Eldrazi Temple                                             | the same                                                           |
| targeting         | provoke target: announces the creature that dies in the block                    | which creature is forced to block (the trigger's target)           |
| resolution-choice | attack trigger: Territorial Kavu keeps its best spell out of the loot            | which mode the attack trigger resolves (chosen, on the stack)      |
| resolution-choice | attack trigger: Territorial Kavu loots away a surplus land                       | the same                                                           |
| resolution-choice | cast during resolution: Counterspell off Chandra counters the bigger spell       | which spell is countered (the target, on the stack)                |
| resolution-choice | cast during resolution: Plague Spores off Chandra aims its land target … (2)     | whose land is destroyed (the target, on the stack)                 |
| resolution-choice | cast during resolution: Raise Dead off Chandra returns the best creature card    | which creature card comes back (the target, on the stack)          |
| resolution-choice | colour fixing: Manamorphose names green for the green spell it casts             | the colour of the mana in the pool                                 |
| resolution-choice | source of your choice: shields itself from the attacking red creature            | which source the prevention shield names                           |
| resolution-choice | source of your choice: shields itself from the burn spell on the stack           | the same                                                           |
| pass              | standing resource: Umezawa's Jitte keeps its counter when the combat is won      | a charge counter on the Jitte (permanent counters are no column)   |

Read by probing the settled board of each candidate (the probe that
`candidateFeatures` reads): the Kavu modes, the Raise Dead target and the five
Manamorphose colours leave identical hands, graveyards and generated vectors,
with the trigger or spell still on the stack in the first two.

## What this says

1. **The shortfall is one shape, not sixteen.** Eleven of the sixteen are a
   choice recorded on a stack object the probe does not resolve: the target
   of a spell, an ability or a trigger, or the mode of a trigger. Both
   vectors count what a stack object IS (its type, its Ops); neither counts
   what it POINTS AT. Side alone would not do: whose land (Mycospawn, Plague
   Spores), whose library (Jace) and whose life (Tendrils) are side
   questions, but the provoke, Counterspell and Raise Dead pairs choose
   between two objects on the SAME side, and the Kavu pairs between two
   modes. What would separate all eleven is a reading of the target's own
   counts (and of the chosen mode's Ops) — and were all eleven separated the
   rule would read 24 of 29: a counterfactual, not a measurement, since no
   such family exists.
2. **Three are state the generator does not read yet:** mana in the pool by
   colour (1), a prevention shield's chosen source (2), counters on a
   permanent (1 — the counter family is player counters only).
3. **One is not a decision.** The two Brushlands differ only in which was
   drawn this turn; the pair is vacuous to a player and kept by the keyer
   because it fails closed. Excluding it would not change the verdict (13 of
   28 is still short of 14).
4. **Contradictions halve.** Not what the gate reads, and worth stating: 20
   of the 40 contradictory pairs were contradictory only because the basis
   is narrow.

## What this does not claim

- Nothing about the exam side: it was not rebuilt, and must stay unseen by
  anything that shapes the vector.
- Nothing about whether a fit over the generated vector orders the separated
  pairs the right way. Separation is necessary for a fit and far from
  sufficient.
- The September census (`verdict-corpus-coverage.md`, 47 blind) read the
  whole corpus under the vector of the time; this one reads the fit side
  only. The two blind counts are not a trend.

## Addendum, 2026-11-28: the holes filled (issue #11125)

> **Measured at** `670565673` (2026-11-28), same command, fit side only: 557
> of 668 Verdicts, 644 Eval Pairs. The exam side was not read. Re-run before
> quoting a number.

**Verdict: PASS, 33 of 37.** Of the 15 real blind pairs named above, 12 are
now separated and 3 are declared below. The corpus is not the one measured
above: it moved with the base, and it now holds the four Minimal Pairs this
issue added, whose own ten blind pairs are all separated. Before those eight entries, and before the
rebase onto `b1857fe8d`, the same columns read 23 of 27 (14 required), also a
pass.

```
corpus: fit side only — 557 of 668 verdicts, 644 pairs (exam side not read)
columns: current→current+generated (blind, contra, addressable)
class               pairs  viol    blind   contra  addressable  vacuous  separated
land-drop              67    24      3→1      6→4        15→19        0          2
cast                  194    28      3→0      6→2        19→26        0          3
activate               87    14      2→1      9→0         3→13        0          1
declare-attackers      52     8      0→0      8→6          0→2        0          0
declare-blockers       91     0      0→0      0→0          0→0        0          0
targeting              21     3      3→1      0→0          0→2        0          2
resolution-choice      54    25     24→1      1→4         0→20        0         23
optional-payment        7     1      0→0      1→0          0→1        0          0
pass                   71    14      2→0      6→5          6→9        0          2
TOTAL                 644   117     37→4    37→21        43→92        0         33

pass rule: separated ≥ ceil(non-vacuous blind / 2) — 33 ≥ 19 of 37: PASS
```

### The columns added

| family                | reads                                                                                                                                                            | separates                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `aim.*`               | what each target of a stack object is: a player, or an object read as the card it is (types, keywords, cost, Ops, tapped / attacking / blocking), by whose it is | Tendrils of Agony, Sowing Mycospawn (2), Counterspell, Plague Spores (2), Raise Dead: 7 |
| `mode.*`              | the Ops of the modes chosen for a stack object (`op.*.stack` counts every mode printed)                                                                          | Territorial Kavu (2)                                                                    |
| `shield.*`            | the source a prevention shield names, read like a target, for the side it protects                                                                               | the two source-of-your-choice pairs                                                     |
| `counter.permanent.*` | counters on permanents, by class (+1/+1, −1/−1, loyalty, any other marker) and by the permanent's card type                                                      | Umezawa's Jitte                                                                         |
| `mana.pool.*`         | the mana floating in each pool by type, and the units under a spending restriction                                                                               | none of the 15 (see below)                                                              |

A counter's kind is free text on a card, so `counter.permanent` names the three
kinds the rules single out and one class for the rest. Every new column is in
the column census and in the no-card-name guard
(`generatedVector/__tests__/`), and none carries a weight: the committed table
is still empty.

### The three not separated, and why

Probing the two settled boards of each pair showed that the note above
misread three of them. None has a choice left on the stack.

| Verdict                                                       | what the two boards differ in                                                                                                                                                                                                              | why no column of this issue reads it                                                                                               |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| colour fixing: Manamorphose names green for the green spell   | nothing. The probe answers the second colour pick itself: green after white, white after green. Both boards hold `{G}{W}`                                                                                                                  | one board, not a blind column: the pair is vacuous to any vector read after the settle. `mana.now` already read the pool by colour |
| ability variant: fateseals atop the OPPONENT's library        | the ability has resolved. What remains is which library's top card the seat has been shown (`knownTo`)                                                                                                                                     | a library is counted and never read; "cards of a library the seat knows" is no column                                              |
| provoke target: announces the creature that dies in the block | the trigger has resolved, the probe answering its "you may" itself: accepted on Craw Wurm (untapped, bound to block), declined on Llanowar Elves (nothing changes). The boards differ in one creature's tapped state and block requirement | a permanent's status (tapped, must block) is read only for an object something points at, never for the battlefield as a whole     |

So the first family is 9 of the 16, not 11. The last two are quantities a
later slice can add: a known-card count per library, and the status of the
permanents on each battlefield.

### The Minimal Pairs added

One per family, in the blade registry (`blade/scenarios.ts`), which is where
the fit reads a Test Position. Each right move was certain, so none was put
to the owner. `mode.*` already had the Territorial Kavu pair.

| family              | anchor: the move is wrong                                                                   | half: one fact changed, the move is right                       |
| ------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `aim`               | the Counterspell cast off Chandra counters Grizzly Bears beside a Craw Wurm                 | the other spell is a Mons's Goblin Raiders                      |
| `shield`            | Circle of Protection: Red names the Hill Giant while the Gray Ogre attacks                  | the Hill Giant is the attacker                                  |
| `counter.permanent` | Umezawa's Jitte spends its charge counter in a block the Gray Ogre already wins (`stretch`) | a Glorious Anthem on the blocker's side makes the block a trade |
| `mana.pool`         | Manamorphose names green twice with Scarwood Goblins `{R}{G}` in hand                       | the spell in hand is the `{G}{G}` Keen-Eyed Curator             |

The Bot plays seven of the eight at its `must` budget today. It spends the
Jitte's counter in the anchor, the miss issue #8294 already records; under the
freeze (ADR 0186, Decision 8) that entry is an example for the fit, not code.
