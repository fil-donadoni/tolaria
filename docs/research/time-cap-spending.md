# Where the field Bot spends its time cap (issue #11983)

> **Dated:** 2026-12-09, engine at `c1b9db9bf` (base tip), bench at
> `⟨HEAD⟩` (`feat/issue-11983`), on the Huawei runner machine (Intel Core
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

⟨VERDICT⟩

## 1. The field, as it is

Two field readings exist, both from the `bot search` reports in Sentry
(`src/lib/ai/bot-search-telemetry.ts`), both at `expert` = 1320 iterations,
3300 ms:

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

**No reading exists at today's cap.** `expert` has run at 8300 ms in
production since the deployment of 2026-11-22 17:27 UTC (`b1e76567e`, the
first to carry PR #10444). The reports are in Sentry only, and the runners
cannot read Sentry: a reading at 8300 ms is owner work, filed as issue
⟨FOLLOWUP⟩. § 3 and § 4 predict what it should show: at the 8300 ms field
rates the settle rule could not fire on any lab decision either (0 of 652 at
each budget), because it counts the 1320 iterations the clock never allows.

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
The other arms ran a uniform third of it (every entry whose index is 0–5
mod 18), ⟨COVERAGE⟩: the machine was shared with other passes and the whole
tier would not fit in the session.

## 3. Iterations spent after the pick was fixed

"Fixed at" = the first iteration from which the final pick is the strictly
most-visited root child at every later iteration. A pick the root rules made
against the visit counts (87 of 652 at 403) has no fixed point and is left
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

⟨FIX-232-971⟩

**Read:** the first root child the priors send the search to is the final
pick, and stays the most-visited throughout, in 270 of 652 decisions (41%) at 403. Nine iterations in ten are spent after the answer the search ends with
is already the one it leads with. The search cannot know that, though: a
lead in visits is not yet a proof (§ 4).

## 4. The clock-aware stop

| field budget                           | settled (of searched) | time saved | per settled decision, median | picks changed against the full cap |
| -------------------------------------- | --------------------: | ---------: | ---------------------------: | ---------------------------------: |
| 232 (Gecko)                            |      231 of 652 (35%) |         7% |                      1610 ms |                                  0 |
| 403 (WebKit)                           |                ⟨A403⟩ |    ⟨A403s⟩ |                      ⟨A403m⟩ |                            ⟨A403c⟩ |
| 971 (Chromium), read off the full tree |                ⟨A971⟩ |    ⟨A971s⟩ |                            — |                           not read |

Today's rule, against the same trees: 0 of 652 at every budget.

At 232, by class (settled / searched): cast 96/280, activate 41/95, pass
42/126, resolution-choice 18/56, declare-attackers 12/25, targeting 8/21,
declare-blockers 7/19, protocol 4/12, optional-payment 3/10, land-drop 0/8.

**Read:** the clock-aware stop changes no pick on the 652 decisions it was run
on, because it is still the proof the settle rule always was: the visit lead
must beat every iteration the clock can still add. That proof has a floor.
The leader cannot have more visits than iterations done, so its lead can beat
the iterations left only once more than half the cap has run. **A
clock-aware stop can save at most half a decision's time.** On the lab it
fires at 0.55–0.90 of the cap (10th–90th percentile 0.67–0.90 at 232, median
0.81), which is why a third of the decisions settle and only 7% of the time
comes back.

**Looser stops**, read off the `full` tree (`loose` in the arm's output): the
visit lead asked to beat only a fraction of the clock's remaining iterations,
the score lead still decisive. "Pick not held" counts decisions whose
most-visited child at the stop is not the pick the full cap made: a proxy for
a changed pick, since the root rules may still override visits there.

⟨LOOSE⟩

## 5. The rate estimate

The clock-aware stop needs the iterations the clock still allows: the cap
left over the rate. Read on this machine's real per-iteration times
(`full` arm, the cap placed at the search's own last iteration), the
estimate's predicted iterations left over the true ones, median and
10th–90th percentile:

| estimator | at 10% of the search | 25% | 50% | 75% |
| --------- | -------------------- | --- | --- | --- |

⟨RATE⟩

**Read:** iterations get cheaper as a search goes on. The first iteration
pays the root's priors (`policyValue` over every candidate) and the early
tree is shallow, so a rate measured from the start **underestimates** the
iterations left, by 12–23% at the median. An underestimate makes the stop
fire later than the clock allows, never earlier, so it is the safe side: on
the virtual clock (exact rate) no pick changed, and a slower estimate only
stops later. A rate over the last quarter of the iterations run is close to
exact at the median but overestimates in a tenth of searches by 9–14%, the
side that could stop a search the clock would still have let run.

## 6. The time bank

**Arithmetic.** A settled decision banks what it did not use; a contested
one (the clock-aware stop did not fire) may draw up to 8300 ms more, so that
no decision runs longer than 16.6 s.

⟨BANK⟩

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
| Chromium |   971 |           1320 |                ⟨C971⟩ |             ⟨C1320⟩ |   ⟨C1320n⟩ |

Kept at 465: counter-ability ETB (tap and stun), self-tap source (pays a {T}
ability from the other lands), wide board with one attacker (issue #10631).
Kept at 805: redirection shield, temporary exile (Flickerwisp onto a vanilla
board, 5/5 seeds red at 403), prowess (Monastery Swiftspear holds the
instant), and the starved target fan-out entry, which declares 15 iterations
and is not meant for a budget override at all. Newly lost at 805: annihilator
(sacrifices the mana rocks and keeps its untapped blockers), 5/5 seeds.

⟨BANK-READ⟩

## 7. The issue's first thresholds, as readings

- **A fifth of the search time saved:** ⟨T1⟩
- **A quarter of the lost `must` decisions won back:** ⟨T2⟩

## 8. What the two builds need

**Issue #11993 (a simple decision closes before its cap).**

⟨B11993⟩

**Issue #11994 (the bank, up to 16.6 s).**

⟨B11994⟩

## 9. Reproduce

```bash
B=docs/research/scripts/brain-bench
node $B/run-settle.mjs build /tmp/settle.js
# one arm, six processes (a uniform third of the tier: --slice s/18, s = 1..6)
for s in 1 2 3 4 5 6; do
  node $B/run-settle.mjs run /tmp/settle.js /tmp/out/full-403.s$s.jsonl \
    --field 403 --arm full --slice $s/6 &
done; wait; cat /tmp/out/full-403.s*.jsonl > /tmp/out/full-403.jsonl
# arms: --arm full | aware; the bank: --arm aware --bank-ms 8300
node $B/summarize-settle.mjs /tmp/out 232 403 971
# the ceiling on the blade, hosted
gh workflow run blade-census.yml -f ref=c1b9db9bf -f tier=must -f iterations=232   # and 465, 403, 805, 971, 1320
node $B/census-bank.mjs c232/blade-census.json c465/blade-census.json
```

Census runs: 232 `48237562689`, 465 `48237566767`, 403 `48237570919`, 805
`48237575361`, 971 `48237580078`, 1320 `48237585001`.
