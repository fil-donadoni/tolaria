# Where the field Bot spends its time cap (issue #11983)

> **Dated:** 2026-12-09, engine at `c1b9db9bf` (base tip), bench at
> `3a5b303e5` (`feat/issue-11983`), on the Huawei runner machine (Intel Core
> i7-8550U, 8 threads, 16 GB, Linux 7.2.5, on mains, 2.1 GHz read) while it
> also ran other pipeline passes (load average 8–14). Node 24.21.0. Census
> arms on the hosted `blade-census.yml` matrix, same sha. **Every number below
> is as of that commit, that machine and that day.** The lab readings are
> iteration counts under a virtual clock (§ 2), so they do not depend on the
> machine; only § 5 (the rate estimate) reads this machine's real times.

**Question.** In the field the clock ends almost every search. Does an easy
decision burn its whole cap while a hard one gets no more than an easy one?
How much of the cap does a search spend after its answer is already fixed, how
much would a clock-aware early stop give back, and what would that time buy
the contested decisions if it were banked?

**The owner's ruling, 2026-12-07.** This is not a study that decides whether
to build:

1. **A simple decision closes before its time cap.** That is a base
   requirement. This note measures how far the field is from it and what the
   fix must respect; the fix is issue #11993.
2. **The time saved is banked** for later, more complex decisions of the same
   game, by accumulation, **up to 16.6 s for one decision** (issue #11994).

The thresholds first proposed in the issue (a fifth of the search time saved,
a quarter of the lost `must` decisions won back) are kept as readings, not as
gates (§ 7).

**Verdict up front.**

1. **The field: the early stop fired once in 1160 searches** (the two field
   readings at 3300 ms, 2026-11-16 and 2026-11-21; § 1). At 8300 ms, before
   the clock-aware stop, it ended 113 of 2272 searches (5.0%, 91 games; read
   on 2026-12-16, § 1).
2. **Nine iterations in ten are spent after the pick is fixed.** On the
   `must` tier at field budgets, 88–93% of a search's iterations come after
   the final pick became, for good, the most-visited root child; in 41–47%
   of decisions that is the first child the priors open, from iteration 1
   (§ 3).
3. **The clock-aware stop is safe and small.** Counting the iterations the
   clock allows instead of the 1320 the budget declares, the settle rule
   fires on 35–40% of decisions, returns **7–9% of the time** and changes
   **no pick** (0 of 877 run live). It cannot return more than half a
   decision from an empty tree: a visit lead beats the iterations left only
   past half the cap (§ 4; a kept tree from tree reuse can lower that).
4. **At Chromium's rate today's rule already fires**: 56 of 225 decisions
   (25%) at 971, since the 8300 ms cap let Chromium past half of 1320.
5. **A looser stop returns a quarter.** The same rule with the visit lead
   against a tenth of the clock's remaining iterations returns **26%** of
   the time, changing no pick, live at 232 and at 971 (a third of the tier each; § 4).
6. **The rate estimate is conservative as it is.** A search's cumulative
   rate underestimates the iterations left by 12–27% at the median (the
   high end at 971), because
   iterations get cheaper as the search goes on: the stop it drives fires
   late, never early (§ 5).
7. **The bank, funded by the proven stop, buys a contested decision about a
   second**: 12–13% of what contested decisions would draw, 28 iterations at
   Gecko's rate and 53 at WebKit's, at no change to the game's total wait.
   The 16.6 s ceiling, where it is reached, keeps 3 of 5 genuine field
   losses at Gecko's rate and 3 of 3 at WebKit's; on Chromium the
   1320-iteration budget stops the search first (§ 6).
8. **The 16.6 s ceiling breaks today's timeout chain**: the consult timeout
   (10 300 ms) and the ladder's hand-off (117 600 ms against an 80 000 ms
   server deadline) must be re-derived in issue #11994 (§ 8).

## 1. The field, as it is

Two field readings exist at 3300 ms, both from the `bot search` reports in Sentry
(`src/lib/ai/bot-search-telemetry.ts`), both at `expert` = 1320 iterations
(the reading at 8300 ms follows them):

| reading (note)                          | window                              | games | searches | stopped by time | by iterations | settled early |
| --------------------------------------- | ----------------------------------- | ----: | -------: | --------------: | ------------: | ------------: |
| `brain-search-in-the-field.md`          | to 2026-11-16                       |    20 |      629 |       614 (98%) |            15 |             0 |
| `field-reading-after-engine-changes.md` | 2026-11-19 14:43 → 2026-11-21 14:53 |    17 |      531 |       528 (99%) |             2 |             1 |

Per engine family:

| window        | engine         | games | searches | by time | by iterations | settled |
| ------------- | -------------- | ----: | -------: | ------: | ------------: | ------: |
| to 11-16      | Chromium       |    13 |      338 |     325 |            13 |       0 |
| to 11-16      | WebKit         |     2 |       64 |      62 |             2 |       0 |
| to 11-16      | Gecko          |     5 |      227 |     227 |             0 |       0 |
| 11-19 → 11-21 | Chromium       |     8 |      262 |     261 |             1 |       0 |
| 11-19 → 11-21 | WebKit desktop |     5 |      124 |     122 |             1 |       1 |
| 11-19 → 11-21 | Gecko          |     3 |      136 |     136 |             0 |       0 |
| 11-19 → 11-21 | phone (iOS)    |     1 |        9 |       9 |             0 |       0 |

**The early stop has fired once in 1160 field searches.** Only one preset
was played in either window: every vs-Bot game is `expert` since issue
#10113.

### At 8300 ms, before and after the clock-aware stop (issue #12149)

> **Dated:** read on 2026-12-16 from Sentry's log explorer
> (`message:"bot search"`, org `filippo-donadoni`, 30 days, 157 reports), base
> tip `c9d22660f`. Times are UTC. The numbers hold for these windows only.

`expert` has run at 8300 ms in production since the deployment of 2026-11-22
17:27 (`b1e76567e`, the first to carry PR #10444). The clock-aware stop (issue
#11993) and the time bank (issue #11994) reached production **together**, in
the deployment of 2026-12-15 09:52 (`7b01aa305`); the one before it
(`b92c8ffc3`, 2026-12-10 12:24) carries neither. Sums are taken by `gameId`,
over games with at least one search.

**Before: 2026-11-22 17:27 → 2026-12-15 09:52**, the baseline for issue
#11993. First report 2026-11-25 15:57, last 2026-12-14 22:09.

| engine         | games | searches |  by iterations |        by time |    settled | fresh iterations per search | kept visits per search |
| -------------- | ----: | -------: | -------------: | -------------: | ---------: | --------------------------: | ---------------------: |
| Chromium       |    34 |      654 |    147 (22.5%) |    478 (73.1%) |  29 (4.4%) |                         715 |                     79 |
| WebKit desktop |     4 |      115 |     13 (11.3%) |    100 (87.0%) |   2 (1.7%) |                         518 |                     55 |
| Gecko          |    52 |     1501 |    435 (29.0%) |    984 (65.6%) |  82 (5.5%) |                         671 |                    195 |
| phone (iOS)    |     1 |        2 |              2 |              0 |          0 |                         934 |                    386 |
| **all**        |    91 |     2272 | **597 (26.3%)** | **1562 (68.8%)** | **113 (5.0%)** |                  676 |                    154 |

**After: 2026-12-15 09:52 → 2026-12-16 12:45** (the last report read).

| engine | games | searches | by iterations |     by time |    settled | time left unused by settled searches |
| ------ | ----: | -------: | ------------: | ----------: | ---------: | -----------------------------------: |
| Gecko  |     7 |      201 |    70 (34.8%) | 105 (52.2%) | 26 (12.9%) |        45.8 s (1.8 s each, the mean) |

What the two windows say:

- **The old rule fired more often in the field than the lab predicted on Gecko
  and WebKit, and less often on Chromium.** § 3 and § 4 predict 0 of 652 at
  the Gecko and WebKit budgets and 25% at Chromium's. The lab's budgets are
  not what the field now runs: Gecko completes 671 fresh iterations per search
  against the 232 assumed in § 2, WebKit 518 against 403, Chromium 715 against
  971. Kept visits also count toward the 1320 and toward the visit lead, and
  the lab has none.
- **The clock still ends about two searches in three**, down from 98–99% at
  3300 ms. Most of the difference went to the iteration budget, not to the
  early stop.
- **After the release the early stop's share on Gecko is 12.9%, against 5.5%
  before.** All 7 games settled at least one search; before, 28 of 52 did.
  Shuffling whole games between the two windows gives a gap this large 2% of
  the time. It is still far from the lab's 35% (§ 10).

What they do not say:

- **The after window is one day, one engine family, 7 games.** No Chromium,
  WebKit or phone game had been reported yet, so the stop's field effect is
  unread there.
- **The gap is not the stop's alone.** The bank shipped in the same
  deployment, with five days of other engine changes. 69 of the 201 searches
  ran past 8300 ms on a loan, up to 16.6 s, so "by time" no longer means
  "at 8300 ms" in that window.
- **Games are not independent devices.** The report names no player, and
  every Gecko game comes from the same class (macOS, 5–8 cores), so it may be
  very few machines. The 4 WebKit games were all reported within 75 minutes on
  2026-11-30.
- **Tree reuse and pondering start inside the before window**, with the
  deployment of 2026-11-26 17:22 (`b42b609be`). Only 3 Chromium games (75
  searches: 45 by iterations, 25 by time, 5 settled) come before it.

Left out: 5 Chromium games (73 searches, 2026-11-27 → 2026-12-03) whose ids
start with `jn7`, the prefix of the local backend's games
(`bot-weak-line-weak-client.md`); every other game in the two windows starts
with `jh7`.

**What the report lacks** to say how far the root pick was from settled when
the clock fired. The report is one aggregate per game: `stopped.iterations`,
`stopped.time` and `stopped.settled` are counts, so no search can be paired
with its own figures. Per search it would need:

- the visit lead of the most-visited root child over the runner-up, and the
  iterations completed (the lead against the iterations a further cap would
  add is the settle rule's own test);
- whether the blended-score lead is decisive (`> outcomeEps`), the rule's
  second conjunct;
- the iteration at which the most-visited child last changed (§ 3's reading);
- the decision's class (the chosen move's kind) and its candidate count;
- the rate inside the search: `msPerIteration.first` is the game's first
  search, not the first iterations of each search (§ 5).

## 2. The lab: how it was read

`docs/research/scripts/brain-bench/` gained a settle seam (`bundle.mjs`,
`settleHook`), patched into `convex/gre/search.ts` at bundle time and never in
the source tree: it reads the grown root after every iteration, lets the
early stop read its remaining iterations from a function, and hands the
blade's own path (`runBladeScenario`) a field budget. `entry-settle.mjs` runs
every `must` entry at its first declared seed (715 entries; 652 are decided by
the search, the rest by a forced or controlled-seat answer and are left out).

**The field budget.** `expert` = 1320 iterations and 8300 ms. The field rate
of each engine family is the one `convex/gre/difficulty.ts` sized the cap on
(Chromium 117 iterations/s, desktop WebKit 48.5, Gecko 28, from
`field-reading-after-engine-changes.md` § 1), so 8300 ms is **971 iterations
on Chromium, 403 on WebKit and 232 on Gecko**.

**The virtual clock.** The search reads time only through `SearchBudget.now`.
The bench's clock advances one field iteration per completed iteration
(`now = done × 8300 / N`), so a search stops by `time` at exactly N
iterations, opens a starved root by policy as a timed field search does, and
replays bit-identically on any machine at any load. What it does not show —
how a real device's rate drifts within a search — is read separately (§ 5).

**The arms.**

- `full`: today's rule. The early stop counts the iterations left in the
  iteration budget (1320 − done), never the clock.
- `aware`: the clock-aware stop. The same `rootDecisionSettled`, its
  remaining iterations the smaller of the budget's and the clock's,
  estimated from this search's measured rate:
  `min(1320 − done, ⌈(cap − elapsed) × done / elapsed⌉)`.
- `bank`: the clock-aware stop with the bank's whole ceiling, 16 600 ms, at
  the same rate.

The `full` arm also records, per iteration, the most-visited root child (a
tie counts as none), its visit lead and whether its score lead is decisive.
From those the summary reads where the pick was fixed and where any
remaining-iterations estimate would have stopped. On the 232 arm the stop
read off the `full` tree matches the live `aware` arm within 2 iterations on
647 of 652 decisions; that is what stands in for the `aware` arm at 971.

**Coverage.** `full` at 232 and 403 and `aware` at 232 ran the whole tier.
The other arms, and the looser stop of § 4 run live at 232 and 971, ran a
uniform third of it (every entry whose index is 0–5
mod 18), 225 decisions searched per third: the machine was shared with other passes and the whole
tier would not fit in the session.

## 3. Iterations spent after the pick was fixed

"Fixed at" = the first iteration from which the final pick is the strictly
most-visited root child at every later iteration. A pick the root rules made
against the visit counts (87 of 652 at 403, 37 and 24 of 225 at 232 and 971) has no fixed point and is left
out of the table.

At 403 iterations (WebKit's field budget), `full` arm:

| Decision Class    | decisions | median fixed at | iterations after, median |     p75 | share of the class's iterations spent after |
| ----------------- | --------: | --------------: | -----------------------: | ------: | ------------------------------------------: |
| land-drop         |         7 |              15 |                      388 |     402 |                                         95% |
| cast              |       248 |               1 |                      402 |     402 |                                         90% |
| activate          |        81 |               1 |                      402 |     402 |                                         90% |
| declare-attackers |        22 |               7 |                      394 |     402 |                                         88% |
| declare-blockers  |        13 |               1 |                      402 |     402 |                                         87% |
| targeting         |        21 |               1 |                      402 |     402 |                                         83% |
| resolution-choice |        49 |              35 |                      368 |     385 |                                         79% |
| optional-payment  |        10 |              11 |                      384 |     394 |                                         86% |
| protocol          |         8 |              23 |                      377 |     393 |                                         84% |
| pass              |       106 |               1 |                      402 |     402 |                                         91% |
| **all**           |   **565** |               — |                  **396** | **402** |                                     **89%** |

At the other two budgets (a uniform third of the tier each, `full` arm):

| Decision Class    | 232: decisions | fixed at, median | after, median | share after | 971: decisions | fixed at, median | after, median | share after |
| ----------------- | -------------: | ---------------: | ------------: | ----------: | -------------: | ---------------: | ------------: | ----------: |
| land-drop         |              3 |                1 |           231 |         96% |              3 |                1 |           970 |         99% |
| cast              |             76 |                1 |           231 |         88% |             78 |                1 |           952 |         96% |
| activate          |             31 |                1 |           231 |         93% |             31 |                1 |           952 |         98% |
| declare-attackers |             12 |                7 |           225 |         72% |             13 |                7 |           796 |         87% |
| declare-blockers  |              4 |                1 |           201 |         77% |              4 |                1 |           886 |         94% |
| targeting         |              9 |                1 |           231 |         93% |             10 |                1 |           878 |         88% |
| resolution-choice |             12 |               35 |           189 |         81% |             19 |               47 |           910 |         74% |
| optional-payment  |              1 |                9 |           223 |         96% |              1 |                9 |           885 |         99% |
| protocol          |              4 |                1 |           206 |         94% |              4 |                1 |           945 |         99% |
| pass              |             36 |                1 |           231 |         93% |             38 |                1 |           930 |         96% |
| **all**           |        **188** |                — |       **231** |     **88%** |        **201** |                — |       **938** |     **93%** |

(At 971, "after" counts to the iteration the search stopped at, which is
earlier than 971 for the 56 decisions today's rule settles.)

**Read:** the first root child the priors send the search to is the final
pick, and stays the most-visited throughout, in 270 of 652 decisions (41%) at 403. Nine iterations in ten (88–93%) are spent after the answer the search ends
with is already the one it leads with. The decisions fixed latest are the
resolution choices (median iteration 35–47) and the attack declarations
(7). The search cannot know that, though: a
lead in visits is not yet a proof (§ 4).

## 4. The clock-aware stop

| field budget                                    | settled (of searched) | time saved | per settled decision, median | picks changed against the full cap |
| ----------------------------------------------- | --------------------: | ---------: | ---------------------------: | ---------------------------------: |
| 232 (Gecko)                                     |      231 of 652 (35%) |         7% |                      1610 ms |                                  0 |
| 403 (WebKit), a third of the tier               |       84 of 225 (37%) |         9% |                      1936 ms |                                  0 |
| 971 (Chromium), a third, read off the full tree |       90 of 225 (40%) |         8% |                            — |                           not read |

Today's rule, on the same trees: 0 of 652 at 232 and at 403, **56 of 225
(25%) at 971**, where it already saves 3% of the cap (the 971 row's 8% comes
on top of that).

At 232, by class (settled / searched): cast 96/280, activate 41/95, pass
42/126, resolution-choice 18/56, declare-attackers 12/25, targeting 8/21,
declare-blockers 7/19, protocol 4/12, optional-payment 3/10, land-drop 0/8.

**Read:** the clock-aware stop changes no pick on the 652 decisions it was run
on, because it is still the proof the settle rule always was: the visit lead
must beat every iteration the clock can still add. That proof has a floor.
The leader cannot have more visits than iterations done, so its lead can beat
the iterations left only once more than half the cap has run. **A
clock-aware stop can save at most half a decision's time** — from an empty
tree (below). On the lab it
fires at 0.55–0.90 of the cap (10th–90th percentile 0.67–0.90 at 232, median
0.81), which is why a third of the decisions settle and only 7% of the time
comes back.

**An empty tree, unlike the field.** Every lab search starts from an empty
root: the blade path passes no kept tree. In the field, tree reuse (PR
#10622) and pondering (PR #10660) shipped after both field readings of § 1.
A consult may start from a kept subtree whose root visits count toward the
budget (ADR 0185), and toward the visit lead. There the half-cap bound does
not hold: a lead carried in from the kept tree can beat the iterations left
sooner. So the lab's savings are a floor for a consult that inherits a tree,
and the field reading at 8300 ms (§ 1, issue #12149) has kept visits in every
engine family.

**Looser stops**, read off the `full` tree (`loose` in the arm's output): the
visit lead asked to beat only a fraction of the clock's remaining iterations,
the score lead still decisive. "Pick not held" counts decisions whose
most-visited child at the stop is not the pick the full cap made: a proxy for
a changed pick, since the root rules may still override visits there.

| field budget       |    lead > 1 × left |   0.5 × |  0.25 × |   0.1 × |       pick not held |
| ------------------ | -----------------: | ------: | ------: | ------: | ------------------: |
| 232, a third (225) | stops 87, saves 8% | 87, 13% | 90, 19% | 91, 26% | 0 at every fraction |
| 971, a third (225) | stops 90, saves 8% | 90, 14% | 90, 19% | 92, 26% | 0 at every fraction |

**Run live** (`--arm aware --fraction 0.1`, the same third): at 232 the stop
settles 91 of 225 decisions, saves **26%** of the time and **changes no
pick** against the full cap; at 971 it settles 91 of 225, saves **26%** of the
time beyond what today's rule already returns there, and **changes no pick**
either.

**Read:** the number of decisions that stop hardly moves with the fraction
(87 → 91 at 232): the score lead's conjunct, not the visit lead, decides WHICH
decisions can stop. The fraction decides only how early they stop: at 0.1 a
decision with a decisive score lead stops as soon as its visit lead is a
tenth of what the clock could still add, about three times the time the
proof returns, at no changed pick on this third of the tier.

## 5. The rate estimate

The clock-aware stop needs the iterations the clock still allows: the cap
left over the rate. Read on this machine's real per-iteration times
(`full` arm, the cap placed at the search's own last iteration), the
estimate's predicted iterations left over the true ones, median and
10th–90th percentile:

| estimator                             | at 10% of the search | 25%              | 50%              | 75%              |
| ------------------------------------- | -------------------- | ---------------- | ---------------- | ---------------- |
| cumulative (from the first iteration) | 0.77 (0.56–0.94)     | 0.83 (0.66–0.97) | 0.86 (0.72–1.00) | 0.88 (0.73–1.04) |
| past the first iteration              | 0.79 (0.59–0.98)     | 0.84 (0.68–0.99) | 0.87 (0.73–1.00) | 0.88 (0.74–1.04) |
| over the last quarter run             | 0.88 (0.63–1.09)     | 0.91 (0.72–1.09) | 0.96 (0.81–1.11) | 0.98 (0.84–1.13) |

(403, whole tier. The 232 arm reads the same within 0.02 at the median; the
971 arm, a third of the tier, reads a little lower: cumulative 0.73, 0.80,
0.84, 0.86.)

These are Node (V8) times, six processes at once on a machine that was also
running other passes; a browser engine's JIT warms differently, so the shape
carries over and the percentages are this machine's.

**Read:** iterations get cheaper as a search goes on. The first iteration
pays the root's priors (`policyValue` over every candidate) and the early
tree is shallow, so a rate measured from the start **underestimates** the
iterations left, by 12–23% at the median at 232 and 403, and by 14–27% at 971. An underestimate makes the stop
fire later than the clock allows, never earlier, so it is the safe side: on
the virtual clock (exact rate) no pick changed, and a slower estimate only
stops later. A rate over the last quarter of the iterations run is close to
exact at the median but overestimates in a tenth of searches by 9–14% (90th percentile 1.09–1.14
across the three arms), the
side that could stop a search the clock would still have let run.

## 6. The time bank

**Arithmetic.** A settled decision banks what it did not use; a contested
one (the clock-aware stop did not fire) may draw up to 8300 ms more, so that
no decision runs longer than 16.6 s.

| field budget                      | settled decisions bank | contested decisions | pool per contested decision | = iterations |
| --------------------------------- | ---------------------: | ------------------: | --------------------------: | -----------: |
| 232 (Gecko)                       |         398 s over 231 |                 421 |                      945 ms |           26 |
| 403 (WebKit), a third of the tier |          164 s over 84 |                 141 |                     1166 ms |           57 |

The pool is 7–9% of the decisions' time, and a contested decision wants the
whole ceiling: at 16.6 s, clock-aware, **4 of 140 contested decisions settle**
at 232 (a third of the tier); the rest run to the new cap and use the full
8300 ms extra (median). Every decision given the whole ceiling would cost
**182%** of today's time (3398 s against 1868 s; 85 of 225 settle).

**Within a game** (`summarize-settle.mjs`: 2000 games of 32 decisions drawn
from the tier, seeded): a settled decision banks what it saved, a contested
one draws what the ceiling run used beyond the clock-aware one, up to the
bank and the ceiling. At 232 the bank meets **12% of the contested demand**:
a contested decision gets 992 ms more on average, **28 iterations**, and
the game's total wait stays where it is (264.5 s against 265.6 s). The longest
single decision reaches the 16.6 s ceiling, when a run of settled decisions
has filled the bank first.

Of the five `must` decisions the `full` arm loses at 232, the ceiling arm's
third of the tier holds two and keeps one (counter-ability ETB, at 464); the census above reads the whole
tier at the ceiling, which is the upper bound: a bank that meets 12% of the
demand buys a contested decision 28 iterations, not 233.

**The ceiling, on the whole `must` tier** (hosted census, 3466 (entry, seed)
jobs per arm, iterations alone, as `blade-at-field-budgets.md` reads them):
the field budget against the iterations 16.6 s buys at the same rate. On
Chromium 16.6 s would buy 1942 iterations, but `expert` stops at 1320: the
bank buys Chromium nothing beyond 1320 unless the iteration budget rises
with it.

| family   | field | at the ceiling | lost at field (solid) | kept at the ceiling | newly lost |
| -------- | ----: | -------------: | --------------------: | ------------------: | ---------: |
| Gecko    |   232 |            465 |                 7 (5) |                   3 |          0 |
| WebKit   |   403 |            805 |                 5 (4) |                   4 |          1 |
| Chromium |   971 |           1320 |                 2 (2) |                   0 |          2 |

Kept at 465: counter-ability ETB (tap and stun), self-tap source (pays a {T}
ability from the other lands), wide board with one attacker (issue #10631).
Kept at 805: redirection shield, temporary exile (Flickerwisp onto a vanilla
board, 5/5 seeds red at 403), prowess (Monastery Swiftspear holds the
instant), and the starved target fan-out entry, which declares 15 iterations
and is not meant for a budget override at all. Newly lost at 805: annihilator
(sacrifices the mana rocks and keeps its untapped blockers), 5/5 seeds; it
is lost at 971 and 1320 too. Lost at 971: the negative control and
annihilator. Newly lost at 1320: the Splinter Twin combo on granted Grizzly
Bears (issue #2469, 4/5 seeds) and the comparative each-step trigger under
Oath of Druids (issue #8734, 3/5).

One entry is red at every budget, 5/5 seeds: the flash-permanent NEGATIVE
CONTROL ("still casts hasty Raging Kavu for lethal this turn"). Like the
starved fan-out, it pins a behaviour at its declared budget, which a census
override replaces; neither says anything about a field budget.

**Read:** a bank funded by the proven stop is small. It returns 7–9% of the
time and a contested decision would use all of a 16.6 s ceiling, so the bank
pays it about a second, not eight. Funded by the 0.1 stop (26% of the time,
§ 4), the same arithmetic gives about 3.6 s per contested decision at 232
(485 s over 134 contested decisions), roughly 100 iterations. The ceiling
itself pays where depth is the limit: at Gecko's and WebKit's rates it keeps
three of the five genuine field losses at Gecko's rate and all three at
WebKit's (the two budget-pinned entries left aside), and costs one at
WebKit's. At Chromium's rate it buys nothing: the
1320-iteration budget stops the search first, and 971 → 1320 keeps no loss and
adds two.

## 7. The issue's first thresholds, as readings

- **A fifth of the search time saved:** **missed by the stop the issue named, met by a looser one.** The
  clock-aware stop returns 7% (232), 9% (403) and 8% on top of today's 3% (971)
  — under a fifth at every budget, and it cannot pass a half by construction
  (§ 4). The 0.1 looser stop returns 26% at 232 and at 971 (live), with no changed
  pick.
- **A quarter of the lost `must` decisions won back:** **met at the ceiling where depth is the limit, not with the bank's real
  funding.** At the full 16.6 s: 3 of 7 field losses kept at Gecko's rate
  (43%), 4 of 5 at WebKit's (80%, one new loss), 0 of 2 at Chromium's (two new
  losses). With the funding the proven stop gives (about +1 s per contested
  decision, 12–13% of the demand), a contested decision gains 28 (232) to 53
  (403) iterations, not the 233–402 the ceiling arms ran.

## 8. What the two builds need

**Issue #11993 (a simple decision closes before its cap).**

- **The rule.** The clock-aware proven stop is safe — no pick changed on 877
  decisions (652 at 232, 225 at 403) — but it saves at most half a decision
  and returns 7–9%. A simple decision that "closes before its cap" in a way
  the player notices needs the looser stop: the same two conjuncts, the
  visit lead against a fraction of the clock's remaining iterations. At 0.1
  it saves 26% with no changed pick on a third of the tier at 232 (live)
  and at 971 (live). It is not a proof any more; the build owes a whole-tier field-budget
  census of it as a variant, at each family's budget, with zero flips.
- **The rate estimate.** The cumulative rate (THIS consult's iterations over
  the time it has run, from the search's start; never the kept tree's root
  visits, which cost this consult nothing) underestimates the iterations
  left by 12–27% at the median, so it stops late, never early: the safe side, and no
  safety factor is needed. A recent-window rate is closer but overestimates in
  a tenth of searches by up to 14%: use it only with a margin. Round the
  remaining iterations UP (the bench uses `⌈⌉`).
- **The picks that must not change.** None changed under either rule here.
  The decisions fixed latest are the resolution choices (median iteration
  35–47) and the attack declarations (7): the build's census should read
  those classes first. The extra-turn guard (`extraTurnGrantAtRoot`) stays:
  it is what the visit/score predicate cannot see.
- **The fixed-iteration path.** The bench patched only the clock path; a
  search without `timeMs` (the blade suite, every test) keeps counting
  `iterations − done` and replays bit-identically.
- **A field baseline**: read before and after the build in § 1 (issue #12149);
  the after window holds Gecko games only.

**Issue #11994 (the bank, up to 16.6 s).**

- **The funding.** The bank holds what the stop returns: 7–9% of the time
  with the proven stop, about 26% with the 0.1 stop. A contested decision
  wants the whole ceiling (4–6 of about 140 settle within 16.6 s), so the
  bank never runs a surplus; the build decides who draws first.
- **The wait.** The bank only spends what was saved: the game's total wait
  stays at today's (264.5 s against 265.6 s for a 32-decision game at 232).
  One decision can now take 16.6 s instead of 8.3 s; in the simulation the
  longest decision reached the ceiling.
- **The timeout chain must move with the ceiling.** `BRAIN_CONSULT_TIMEOUT_MS`
  is `HARDEST_SEARCH_TIME_MS` + 1500 + 500 = 10 300 ms today; a 16.6 s consult
  needs it at 18 600 ms or it is cut as a timeout. `BOT_WATCHDOG_MS` follows
  (19 600 ms), and so does the ladder's hand-off,
  `BOT_LADDER_HANDOFF_MS` = 6 × `BOT_WATCHDOG_MS`: 67 800 ms today, **117 600 ms
  at the ceiling, past `BOT_SERVER_DEADLINE_MS` (80 000 ms)**. The chain is
  asserted by `brain-client-timeout.bot.test.ts` and
  `useVsAiDriver-liveness.bot.test.ts`; the build must derive it from the
  ceiling and resize the server deadline or the ladder.
- **Chromium needs the iteration budget too.** At 117 iterations/s, 16.6 s is
  1942 iterations and `expert` stops at 1320. The bank buys Chromium at most
  349 iterations, and on the census those cost two `must` entries and keep
  none.

## 9. Reproduce

```bash
B=docs/research/scripts/brain-bench
node $B/run-settle.mjs build /tmp/settle.js
# one arm, six processes (a uniform third of the tier: --slice s/18, s = 1..6)
for s in 1 2 3 4 5 6; do
  node $B/run-settle.mjs run /tmp/settle.js /tmp/out/full-403.s$s.jsonl \
    --field 403 --arm full --slice $s/6 &
done; wait; cat /tmp/out/full-403.s*.jsonl > /tmp/out/full-403.jsonl
# arms: --arm full | aware | shipped (§ 10); the bank: --arm aware --bank-ms 8300;
# the looser stop: --arm aware --fraction 0.1 (files loose-<N>.jsonl)
node $B/summarize-settle.mjs /tmp/out 232 403 971
# the ceiling on the blade, hosted
gh workflow run blade-census.yml -f ref=c1b9db9bf -f tier=must -f iterations=232   # and 465, 403, 805, 971, 1320
node $B/census-bank.mjs c232/blade-census.json c465/blade-census.json
```

Census runs: 232 `48237562689`, 465 `48237566767`, 403 `48237570919`, 805
`48237575361`, 971 `48237580078`, 1320 `48237585001`.

## 10. The shipped rule, re-read (issue #11993)

> **Dated:** 2026-12-10, engine and bench at `76d0cb394`
> (`feat/issue-11993`), on the same Huawei runner machine, Node 24.21.0,
> virtual clock as in § 2. 718 `must` entries, 655 decided by the search.

Issue #11993 ships the clock-aware stop of § 4 at fraction 1
(`clockAwareRemaining` in `convex/gre/search.ts`), with one guard the bench
arm did not have: the clock's estimate is not read before 10% of the search
has run (`CLOCK_RATE_MIN_SEARCH_SHARE`, § 5's earliest reading). The bench's
new `shipped` arm runs the engine's own rule, no override, against the
`full` arm (the rule before it):

| field budget                  | settled (of searched) | time saved | per settled decision, median | picks changed against the full cap |
| ----------------------------- | --------------------: | ---------: | ---------------------------: | ---------------------------------: |
| 232 (Gecko), whole tier       |      231 of 655 (35%) |         7% |                      1610 ms |                                  0 |
| 403 (WebKit), whole tier      |      233 of 655 (36%) |         8% |                      1936 ms |                                  0 |
| 971 (Chromium), a third (224) |       85 of 224 (38%) |         8% |                      1787 ms |                                  0 |

At 971 the `full` arm already settles 54 of 224 under the old rule; the 8%
comes on top of what it returns. The 232 row matches § 4's live `aware` arm
(231 settled, 7%, median 1610 ms): on an empty tree the 10% guard never binds,
since the visit lead can beat the iterations left only past half the cap (§
4).
