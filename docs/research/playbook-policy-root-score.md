# The Playbook Policy's confidence in the final root score (issue #14280)

> **Dated:** 2026-12-24, Rome. Measured on Tolaria `7a192fc973` (branch of
> issue #14280 before its rebase). MacBook, in process, no service.
> Aggregates only.

**Short answer.** It is the first way in that moves the exam: with `κ · pull`
added to the proposal's final score the Bot agrees with the owner on 63.8% of
the exam, against 53.1% alone. It also turns 83 `must` entries red. All 83 are
positions the Policy gets wrong by itself: the term carries its advice through,
the good and the bad. By the rule written before the results, there are no
paired games, and the owner decides.

## What was run

The 177 graded exam Verdicts, 5 seeds, 100 iterations, the store of issue
#13934 (4,992 entries) and three fits on it (12505, 12506, 12507).

| Arm | What the proposal gets |
| --- | --- |
| Base | nothing: Bot alone |
| Reseed | nothing: Bot alone, seeds 101 to 105 |
| 1. Today (`playbook-policy-weight-1`) | visits, weight 1 |
| 2. Heavier pull (`playbook-policy-weight-4`) | visits, weight 4 |
| 3. Scored (`playbook-policy-weight-1-scored`) | visits, weight 1, and `κ · pull` on its final root score |

`pull`, from 0 to 1, is the Policy's calibrated confidence. Intervals are 95%,
a bootstrap of 10,000 resamples of whole Verdicts, the three fits together.

## How κ was set

On the Playbook side, never on the exam: 77 Verdicts, 1,155 cells (one Verdict,
one seed, one fit), 481 of them with a pick that is not the proposal. No
reading used which move is right.

- **The issue's definition gave 0.020**, the median distance between the
  proposal's score and the best move's. The final pick already treats scores
  within 0.05 as equal and settles them on material, so a term that small did
  nothing: 2 picks of 385 changed.
- **The owner set 0.17** before any exam row of arm 3 existed. It is the median
  of `(distance + 0.05) / pull`: the value that puts the proposal ahead of the
  band in about half of those cells (254 of 481).

One value was run. No other was tried.

## The exam

| Arm | Agreement | Against Base, in points |
| --- | ---: | ---: |
| Base | 53.1% | |
| Reseed | 52.7% | −0.5 (−2.4 to +1.5) |
| 1. Today | 52.6% | −0.5 (−2.6 to +1.5) |
| 2. Heavier pull | 52.1% | −1.1 (−3.8 to +1.7) |
| **3. Scored** | **63.8%** | **+10.7 (+5.3 to +16.2)** |
| 3, fit 12505 / 12506 / 12507 | 63.1 / 62.9 / 65.4% | +9.9 / +9.8 / +12.3 |

Each of the three fits has its own interval above zero. The Policy alone is
right on 105, 107 and 109 of the 177. No exam Verdict is in the store.

**How often the pick becomes the proposal**, where Base does not play it (1,108
cells, 97 Verdicts):

| Arm | All | Proposal right | Proposal wrong |
| --- | ---: | ---: | ---: |
| Reseed | 12.0% | 15.0% | 7.9% |
| 1. Today | 13.1% | 15.3% | 10.1% |
| 2. Heavier pull | 16.1% | 17.6% | 13.9% |
| 3. Scored | 61.0% | 67.6% | 52.0% |

**By Decision Class**, agreement and arm 3 against Base:

| Class | Verdicts | Base | Reseed | Arm 1 | Arm 2 | Arm 3 | Arm 3 − Base |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `pass` | 48 | 58.3 | 58.8 | 58.8 | 60.6 | 79.0 | +20.7 (+11.4 to +30.9) |
| `land-drop` | 38 | 52.1 | 51.6 | 50.7 | 50.5 | 70.0 | +17.9 (+5.9 to +30.0) |
| `cast` | 34 | 49.4 | 47.6 | 50.4 | 49.8 | 61.6 | +12.2 (−4.8 to +28.6) |
| `declare-attackers` | 22 | 74.5 | 70.9 | 70.9 | 67.6 | 73.6 | −0.9 (−15.5 to +12.6) |
| `activate` | 15 | 40.0 | 41.3 | 39.1 | 33.8 | 28.4 | −11.6 (−27.3 to +0.0) |
| `declare-blockers` | 10 | 34.0 | 36.0 | 34.0 | 34.0 | 34.0 | 0 |
| `resolution-choice` | 7 | 20.0 | 20.0 | 20.0 | 20.0 | 20.0 | 0 |
| `optional-payment` | 3 | 73.3 | 80.0 | 73.3 | 73.3 | 73.3 | 0 |

**Time per search**: 4.2 s for Base and Reseed, 4.1 s for arms 1 and 2, 5.4 s
for arm 3. Arm 3 ran after the others on a shared machine, so its difference is
not a cost of the term.

## The rule and the row that matched

1. Neither arm gains → stop. **Not matched**: arm 3's interval is above zero.
2. At least one gains → read the `must` tier on one fit, for arm 1 and each
   gaining arm. **Matched**, for arm 3 only.

The `must` tier, fit 12505, 798 tests:

| Arm | Red |
| --- | ---: |
| 1. Today | 1 |
| 3. Scored | 84 |

The one red of arm 1 (`converts two creatures into a lethal Lava Axe`) is red
under arm 3 too. **83 more are red**, so arm 3 is not a candidate for paired
games: the owner decides. All 83 are named in
[the issue's comment](https://github.com/fil-donadoni/tolaria/issues/14280#issuecomment-8032340037).

## Beside the rule: where the 83 come from

- **All 83 are entries the Policy alone gets wrong.** It is wrong on 262 of the
  682 questions of the `must` tier it can be asked; under arm 3, 84 of the 262
  reach the Bot's pick. None comes from an entry the Policy gets right.
- **The Bot passes in 64 of the 83**, on every seed that fails. It should have
  acted.
- **44 are `activate` and 31 `cast`**; 4 are `pass` and 4 `declare-attackers`.
  `activate` is also the class the exam reads worst.

So the exam's gain and the `must` reds are one effect. Most of the gain is on
`pass`, where the Policy rightly holds back; most of the reds are positions
where it holds back and should not.

## Limits

- **The exam was read again, as a diagnostic.** The same Verdicts are weaker
  evidence for a later claim of strength, and +10.7 is not one.
- **The two sets are not the same kind of position.** The exam holds decisions
  from games; the `must` tier holds hand-built ones, many written because a Bot
  got them wrong. 83 of 798 is not a rate of blunders in games.
- **κ is one value**, read where the Policy was fitted: 63 of the 77 Playbook
  Verdicts are in its store. Its confidence there may run higher than on the
  exam.
- **The `must` tier was read on one fit.** Fit 12505 was named after the exam
  reading and before the `must` reading; it is the middle one on the exam.
- **The early stop.** The search can settle on a leader while a proposal with
  few visits could still move. The term is counted in that check, the later
  change of the proposal's own score is not.
- **Classes under 20 Verdicts are indicative**, `activate` included.

The shipped `playbookRootWeight` stays 0.
