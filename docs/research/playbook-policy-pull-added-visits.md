# Does the Playbook Policy's root pull starve the other moves? (issue #14269)

> **Dated:** 2026-12-24, Rome. Measured on Tolaria `b0cca64a7f` (branch of
> issue #14269 before its rebase). MacBook, in process, no service.
> Aggregates only.

**Short answer.** No. Giving the other moves their visits back changes nothing:
the pick moves off the proposal in 14.6% of the cells with today's pull and in
14.3% with the pulled visits added on top. The Bot alone, given another seed,
moves off it in 14.3% as well. The rule written before the results reads
**instability**: at 100 iterations the pick changes this often by itself.

## What was run

The 177 graded exam Verdicts, 5 seeds, 100 iterations, the store and the three
fits (12505, 12506, 12507) of issue #13712, every proposal, weight 1.

| Arm | Budget |
| --- | --- |
| Base: Bot alone | 100 |
| A: the Policy as today | 100, bought visits included |
| B: bought visits added (`playbook-policy-weight-1-added-visits`) | until 100 earned visits, at most 200 |
| C: Bot alone, seeds 101 to 105 | 100 |

A **bought visit** is a root selection the proposal wins only through the pull
(issue #12077). A **cell** is one (Verdict, seed, fit) whose fit proposes a
move with a pull above zero: 2,295 cells, on 153 Verdicts. An **off-proposal
change** is a pick that differs from Base's and is not the proposed move
itself. Intervals are 95%, a bootstrap of 10,000 resamples of whole Verdicts.

## The rule and the row that matched

| Rate of off-proposal changes | Cells | Rate |
| --- | ---: | ---: |
| `a`: the Policy as today | 334 | 14.6% (11.0 to 18.5) |
| `b`: bought visits added | 328 | 14.3% (10.8 to 18.1) |
| `c`: another seed, no Policy | 328 | 14.3% (10.7 to 18.1) |

1. **Starvation confirmed** asks for an interval of `a − b` above zero and `b`
   at most half of `a`. `a − b` is 0.3 points (−0.5 to 1.1): **not held**.
2. **Instability** asks for `c` at least 0.75 of `a`. It is 0.98: **matched**.

What the issue attached to this row: the pick at 100 iterations is the thing
to work on, with or without a Policy. The owner decides.

## Beside the rule

| | Base | A | B | C |
| --- | ---: | ---: | ---: | ---: |
| Pick differs from Base's | — | 22.0% | 21.4% | 20.3% |
| Pick equals the proposal | 49.7% | 51.5% | 51.0% | 49.7% |
| Mean iterations, over the cells | 99.7 | 99.4 | 116.9 | 99.6 |
| Mean bought visits, over the cells | 0 | 13.9 | 17.0 | 0 |
| Cells that stopped under 100 | 105 | 70 | 0 | 99 |
| Time per search, over all Verdicts | 3.9 s | 3.9 s | 4.3 s | 3.9 s |

B never reached its cap of 200.

Exam agreement on single seeds, Base 53.1%:

| Arm | Agreement | Against Base, in points |
| --- | ---: | ---: |
| A, three fits | 53.4% | +0.3 (−1.5 to +2.3) |
| A, fit 12505 / 12506 / 12507 | 53.8 / 52.7 / 53.9% | +0.7 / −0.5 / +0.8 |
| B, three fits | 52.9% | −0.2 (−1.9 to +1.6) |
| B, fit 12505 / 12506 / 12507 | 53.6 / 51.5 / 53.7% | +0.5 / −1.6 / +0.6 |
| C | 52.7% | −0.5 (−2.4 to +1.5) |

No arm can be told from the Bot alone.

## Exploratory: the pull hardly reaches the pick

Read after the rule, and part of no rule. The pull turns 170 picks into the
proposal and turns 128 away from it; another seed does 137 and 136. The share
of picks that equal the proposal rises by 1.8 points over Base (−0.3 to 4.1).
So on these positions about 14 bought visits in 100 leave the pick close to
where another seed would leave it: there is little damage to undo, and little
advice coming through either.

This also corrects issue #13712's reading
(`playbook-policy-in-the-bot.md`, § Exploratory). A pick that differs from the
Bot's and is not the proposal was booked there as an effect of the pull. Most
of it is what any change to the search produces.

## Limits

- **The exam is used here as a diagnostic.** The same Verdicts are weaker
  evidence for a later claim of strength.
- **Exam positions, not game positions.** Issue #13712 read its 43% in games
  and by class; this reads the exact move on exam Verdicts. The two shares are
  not comparable.
- **Equal rates are not equal changes.** The rule compares how often the pick
  moves, not whether A and C move it on the same cells.
- **100 iterations only.** Nothing here says how fast the instability falls
  with a larger budget.
- **The early stop almost never fires in B**, which counts the iterations left
  up to its cap. B may give the other moves slightly more visits than Base has,
  not only as many. That favours B, and B still shows no gain.
- **Time was read on a shared, loaded machine**: a cost in order of magnitude.

The shipped `playbookRootWeight` stays 0.
