# What the search's iterations are worth (issue #14776)

> **Dated:** 2026-12-28, Rome. Every search ran at `4ac76788cf`, on the
> owner's MacBook, six processes at once. The thresholds were confirmed by the
> owner on the issue before any arm ran, and the readers were written before
> any row existed. The run directory is private
> (`~/playbook-runs/iterations-14776`). Only aggregates appear here.

**Question.** `expert` may search up to 1320 iterations a decision, and the
Playbook's synthetic games are played at 100. Do the later iterations make the
Bot's decisions better, and are its useless activations the price of a short
search?

**Verdict up front.**

- **Flat, then flat.** From 100 to 400 iterations agreement with the owner
  moves by 0.0 points (−3.5 to +3.5), from 400 to 1320 by +0.9 (−1.4 to +3.3).
  That is the third row of the issue's table: 100 is enough for the rounds, the
  production ceiling comes down, and strength work moves to how the Bot values
  a position.
- **A deeper search is steadier, not more right.** Two seeds differ on 20.5% of
  the picks at 100 iterations and on 8.6% at 1320.
- **The useless activations do not come from the budget.** On the positions
  where the judge passes, the Bot activates 43.8% of the time at 100 iterations
  and 40.3% at 1320. The rule asked for at least a halving.
- **The search is the wait**: about 99% of it, 8.3 s for the median decision.

## A. Agreement by budget

The 177 graded exam Verdicts, the Bot alone (no Playbook), five seeds each.
The Sealed Exam was not read. Brackets are 95% intervals, bootstrap over whole
Verdicts.

| ceiling         | iterations run | agreement           | s per search |
| --------------- | -------------: | ------------------- | -----------: |
| 100             |             97 | 51.9% (45.2 to 58.5) |          3.1 |
| 100, other seeds |            97 | 52.4% (45.8 to 59.0) |          3.1 |
| 200             |            194 | 51.4% (44.6 to 58.1) |          5.7 |
| 400             |            388 | 51.9% (44.9 to 59.0) |         10.8 |
| 700             |            678 | 52.7% (45.5 to 59.7) |         18.5 |
| 1320            |           1277 | 52.8% (45.5 to 60.0) |         41.7 |

The seconds were read with six searches at once and other work on the machine:
they compare the arms roughly and are not a player's wait.

| step         | paired difference    | reads as  |
| ------------ | -------------------- | --------- |
| 100 → 400    | 0.0 (−3.5 to +3.5)   | flat      |
| 400 → 1320   | +0.9 (−1.4 to +3.3)  | flat      |
| 100 → 200    | −0.5 (−2.8 to +1.8)  | shape only |
| 200 → 400    | +0.5 (−1.7 to +2.5)  | shape only |
| 400 → 700    | +0.8 (−1.2 to +2.9)  | shape only |
| 700 → 1320   | +0.1 (−1.8 to +2.3)  | shape only |
| 100 → 1320   | +0.9 (−2.8 to +4.6)  | shape only |
| 100 → reseed | +0.6 (−1.6 to +2.8)  | control   |

The whole step from 100 to 1320 is about the size of the step to other seeds.
Its interval reaches +4.6, so a small gain is not excluded.

**How often the pick changes.** "Within" compares two seeds of one budget;
"across" compares any seed of one budget with any seed of the other. The excess
is across minus the mean of the two withins, the part the budget explains.

| ceiling | within |     | pair        | across | excess               |
| ------- | -----: | --- | ----------- | -----: | -------------------- |
| 100     |  20.5% |     | 100 and 200  |  19.0% | 0.0 (−1.3 to +1.5)   |
| 200     |  17.5% |     | 200 and 400  |  15.3% | +0.4 (−0.9 to +1.8)  |
| 400     |  12.3% |     | 400 and 700  |  12.9% | +0.5 (−0.5 to +1.7)  |
| 700     |  12.5% |     | 700 and 1320 |  11.3% | +0.7 (−0.5 to +2.4)  |
| 1320    |   8.6% |     | 100 and 400  |  20.6% | +4.2 (+1.9 to +6.7)  |
|         |        |     | 400 and 1320 |  13.0% | +2.6 (+0.8 to +4.8)  |
|         |        |     | 100 and 1320 |  20.9% | +6.4 (+3.8 to +9.3)  |

So the budget does change some picks. The changes do not add up to better ones.

**Per Decision Class.** The classes are small and none decides anything here.

| class               |   n |  100 |  200 |  400 |  700 | 1320 |
| ------------------- | --: | ---: | ---: | ---: | ---: | ---: |
| `activate`          |  15 | 38.7 | 38.7 | 40.0 | 44.0 | 41.3 |
| `cast`              |  34 | 47.6 | 50.0 | 50.0 | 48.2 | 50.6 |
| `declare-attackers` |  22 | 72.7 | 70.9 | 72.7 | 75.5 | 76.4 |
| `declare-blockers`  |  10 | 32.0 | 36.0 | 40.0 | 40.0 | 40.0 |
| `land-drop`         |  38 | 50.5 | 48.9 | 50.5 | 53.7 | 51.1 |
| `optional-payment`  |   3 | 66.7 | 53.3 | 33.3 | 20.0 |  6.7 |
| `pass`              |  48 | 58.3 | 56.7 | 56.7 | 56.7 | 58.8 |
| `resolution-choice` |   7 | 20.0 | 22.9 | 20.0 | 20.0 | 20.0 |

`optional-payment` falls at every step, on three Verdicts: a thing to look at if
that class is ever worked on, not a finding.

## B. Where the wait goes in production

Sentry's `bot.consult` spans, production games at `expert`, from the deployment
of 2026-12-15 that shipped the clock-aware stop (issue #11993) and the time bank
(issue #11994). Read on 2026-12-26 and again on 2026-12-28.

| engine (2026-12-28) | games | decisions | median |    p90 | iterations, mean |
| ------------------- | ----: | --------: | -----: | -----: | ---------------: |
| Gecko               |    28 |     1,108 |  8.3 s | 16.6 s |              650 |
| Chromium            |     7 |       240 |  8.3 s | 16.6 s |              468 |

The field moved by one game between the two readings. The rest is from the
first one: 34 games, 1,316 decisions, 1,136 searches.

- The search is 98.8% of the wait; the longest decision took 16.7 s.
- 662 searches ended on the clock (58%), 361 on the iteration count (32%) and
  113 on the early stop (10%).
- Estimated wait saved by a lower ceiling, cutting each search at its own mean
  cost per iteration: 13% at 700, 30% at 400, 51% at 200, 71% at 100. Early
  iterations cost more than late ones, so the real saving is somewhat smaller.

The spans name no player, so the games may come from few machines.

## C. The useless activations

In the second breadth round (issue #13899) the Bot chose an activation on 1,096
positions. The 976 where the judge passes (803) or agrees with the Bot (173)
were searched again, one seed per arm; the 100 baseline pools two seeds, neither of them the recorded pick. A bracket is the 95% interval of
the ratio to the baseline.

| the judge…                       |   n | 100 (baseline) | 400                      | 1320                     |
| -------------------------------- | --: | -------------: | ------------------------ | ------------------------ |
| passes: the Bot still activates  | 802 |          43.8% | 44.5%, ×1.02 (0.96–1.08) | 40.3%, ×0.92 (0.85–0.99) |
| agrees: the Bot finds it again   | 173 |          58.7% | 65.3%, ×1.11 (1.03–1.21) | 63.6%, ×1.08 (0.99–1.19) |

- **Not the budget**: thirteen times the iterations remove 8% of the useless
  activations, against the 50% the rule asked for. By the issue's reading they
  come from how the Bot values the position.
- **The right ones gain a little by 400**: 65.3% found again against 58.7%, and
  no more at 1320.
- **Another seed alone removes more than half of them** (100% recorded, 43.8%
  searched again), and the two baseline seeds disagree on 230 of the 802
  positions. The guess, not measured: activating and passing score almost the
  same on many of these positions, and chance picks.
- One of the 803 positions no longer rebuilds and is left out. The issue counted
  143 right activations; that count could not be reproduced. The 173 are every
  position whose recorded activation is among the judge's answers.

## Limits

- Single decisions, not games won. A budget may be worth something over a game
  that no single graded decision shows.
- 177 Verdicts: a gain under about 4 points can hide in the intervals.
- The Bot alone. With the Playbook inside the search the curve may differ.
- One machine and a fixed count of iterations. In production the clock ends most
  searches first.

## Recommendations, for the owner to rule on

1. **The Playbook's rounds: stay at 100 iterations.** Nothing here says a deeper
   Bot would play recognisably better, and no entry in the store is thrown away.
2. **Production: bring `expert` down to 400 iterations, the clock cap as it is**
   (estimated 30% less wait). Not lower in the first step, though the curve is
   flat down to 100: of 601 `must` decisions 11 were lost at 200 iterations and
   40 at 71 (`blade-at-field-budgets.md`), while most of those entries are
   proven at 400, and the right activations of § C were found more often at 400
   than at 100. `hard` asks for 1200 and would have to come down with it. The
   change is its own issue.
