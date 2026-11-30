# Rollout policy cost: what a cheaper greedy pick buys and loses (issue #10134)

> **Dated:** 2026-11-22, at `f98284f5b` (base tip), on the development MacBook
> (Apple M1 Pro, 8 cores, 16 GB) while it was also the pipeline's runner and
> another session built beside it: load average 3–125 throughout. Node 24.21.0
> (V8 13.6), Playwright 1.62.1 (Chromium 151.0.7922.34, Firefox 153.0).
> **Every number below is as of that commit, that machine and that day**,
> except the appendix: a first pass of 2026-11-19 at `0c7a640a2` on the Huawei
> runner, on two other field boards, kept apart and labelled; and the
> `epsilon:1` rows, read the same day at `66c88010b4` (footnote ³). Slice of
> PRD issue #10017; the owner's ruling is § 6.

**Question.** The owner ruled (issue #10027, `expert-think-longer.md` § 5)
that `expert` must reach 400 iterations per search on every engine family.
Since PR #10444 (issue #10029) `expert`'s cap is 8300 ms, sized so desktop
WebKit reaches 400: 400 iterations in 8.3 s is 20.75 ms per iteration. The
field rates behind that cap (`field-reading-after-engine-changes.md`,
2026-11-19 → 21, read under the earlier 3300 ms cap) are 117 iterations per
second in Chromium, 94 on an iPhone, 48 in desktop WebKit and 28 in Gecko:
Gecko completed 94 iterations per search and would complete about 236 under
the new cap, a projection no field reading confirms yet. Per-iteration engine
work moved about 2% per change (PR #10103, PR #10100). Every rollout plays to
the start of the Bot's next turn (ADR 0015), and at every ply with more than
one candidate the greedy default policy (`selectRolloutMove`, ADR 0021) clones
the state, applies, settles and evaluates **every** candidate before playing
one. How much of an iteration is that policy, and what does a cheaper one buy
in time and lose in decisions?

**Verdict up front.**

1. **On blade boards the policy is not where the time goes; on field boards it
   is.** A blade `must` search spends 10–20% in the policy's probes and 41–60%
   in the tree's own descent (§ 1). Four late-game production boards spend
   **62–73%** in the probes and 4–11% in the descent: 7–12 probing plies per
   rollout with 5.2–8.1 candidates each (44–99 probes per rollout), against
   about 3 per rollout on a blade board. The issue's multiplier holds where
   the field Bot is slow, and nowhere else.
2. **No policy that still probes buys the order of magnitude.** No probe at
   all is the ceiling: the rollout's own random playout (`epsilon:1`) is
   3.1–6.1× faster per iteration on a field board, in V8, and the unfiltered
   one (`prefix:0`) 3.0–5.7×. Probing two
   candidates (`topk:2`) buys 1.6–2.7× there and three (`topk:3`) 1.6–2.4×,
   over a search's first 20 to 60 iterations. In Chromium and Firefox, over a
   board's first 10 iterations (the probe-densest window), `topk:2` reads
   2.2–3.3× and `topk:3` 1.9–3.4× (§ 2). On a blade board `topk` buys 1–3%.
3. **Probing three candidates loses no tested decision at the declared
   budgets.** There `topk:3` flips 0 of the 574 searched `must` entries, the
   same count as the dice alone. At Gecko's field budget of 94 iterations and
   equal time the red entries go from 17 to 9–13. Today's policy given the
   same iteration counts reads 6–8, so the gain is what the extra iterations
   are worth, and `topk:3` reads a few entries behind today's policy at equal
   iterations in every comparison at that budget, inside one seed's noise. At
   236, the same field rate under today's cap, it reads inside the dice.
   `topk:2` is faster and loses one tested decision in every arm. `topk:4`,
   measured as the owner's reference, is slower than `topk:3` and keeps no
   more decisions. A shorter
   rollout and the unfiltered random playout lose 7–14 entries at the
   declared budgets. The faithful random playout loses 4 there, the
   held-answer decisions at every budget; at equal time it is ahead of
   `topk:3` at 94 iterations and behind it at 236. The blade's
   boards are narrow, so all of this is a strong reading for narrow boards
   and a thin one for wide ones (§ 3).
4. **A memo of the probes is dead on arrival** (§ 4): an exact ply key
   recurs 0.3% of the time within one search; a key blind to the libraries
   12.6% on blade boards and 0–9% on the field boards where it would pay.
5. **Recommendation:** build `topk:3` as the rollout's policy, in an
   implementation slice (§ 5). It about doubles the iterations on the boards
   where the field Bot is slowest and does not reach 400 there by itself: at
   V8's rates on the four boards, 36–173 iterations per 8.3 s become about
   70–270. The owner ruled for it on 2026-11-22 (§ 6); the implementation
   slice is issue #10473. The field reading after release (§ 7,
   2026-11-27) neither confirms nor refutes the cut: the window before it
   holds three Chromium games and no other family.

## Method

The bench of `brain-search-off-the-dev-machine.md` (one esbuild bundle of the
real search, every engine runs the same bytes), with a rollout seam patched
in AT BUNDLE TIME only (`bundle.mjs`, `rolloutHook`; the source tree's
`search.ts` is untouched, so nothing here changes a default):

- `rollout` and `selectRolloutMove` become wrappers that hand their call to
  an installed hook; the ply loop reads a hook's ply cap before
  `MAX_ROLLOUT_PLIES`; every rollout ply reports itself (a forced pass, or a
  played move and its candidate count). Each patch must match once or the
  build throws; all of them matched at `f98284f5b`. With no hook installed,
  and with the `base` policy installed, the bundle picks the same moves as
  the unpatched one (three searched blade positions at 150 iterations and one
  field board at 12, compared move by move).
- **The candidate policies** (`rollout-policies.mjs`), each installed for a
  whole search and active only inside a rollout (the root's own reads of the
  greedy pick are left alone):

| policy      | what the greedy ply does                                                                                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `base`      | today: probe every candidate, play the best                                                                                                                                                                                               |
| `topk:K`    | rank the candidates by a static per-move-kind score (land > cast > activation / attack / block > turn face up / foretell / plot / companion > other > empty declaration > pass) and probe only the best K, `pass` always among them       |
| `prefix:N`  | probe for the rollout's first N greedy plies, then play a uniform-random candidate, UNFILTERED (below); `prefix:0` probes nothing, the speed ceiling of any probe cut                                                                     |
| `epsilon:E` | today's rollout with its epsilon set to E: at a ply with a real choice it plays its own random draw, exclusion filters applied, with probability E and the greedy pick otherwise; `epsilon:1` probes nothing, the FAITHFUL random playout |
| `cap:N`     | today's pick, the rollout cut after N plies and closed by `scoreLeaf` where that comes before the next turn of the Bot                                                                                                                    |
| `memo`      | today's pick, memoised by the ply's exact state and candidates; `memo-public` keys without the libraries; `memo-count` only counts the key's recurrence                                                                                   |
| `reseed`    | today's pick on another random stream (one extra draw before every rollout): the noise control, the decisions that move with nothing but the playouts' dice                                                                               |

`prefix` is not the rollout's own random play. When today's rollout plays a
random move (its epsilon branch) it first drops the moves a random draw must
never take: the sacrifice conversions and the exchange sacrifices
(`isTransientSacrificeConversion`, `isRemovalExchangeSacrifice` and their
family), evoke casts (`isEvokeCast`), a source's body-damage conversion, and
the moves that flip a step-target gate. The bench's `prefix` draws from every
candidate. Its speed is a fair ceiling (no probe is no probe); its quality is
that of an unfiltered random playout. The faithful one is `epsilon:1`: a
second seam makes `rolloutEpsilonFor` return a bench value, so at 1 every ply
with a real choice takes the rollout's own random branch, filters included,
and `selectRolloutMove` is never called from a rollout.

- **The split** (`profile-rollout.mjs`): a V8 CPU profile of one search
  (500 µs sampling) folded by the iteration's own structure: `descent` (not
  under `rollout`: selection, expansion, determinization, the tree's moves
  and priors), and under `rollout` by its direct callee: `probes` (the greedy
  pick), `apply` (the chosen move), `enumerate`, and the rest (leaf
  evaluation, forced answers, filters). **Counts** (`run-rollout.mjs counts`):
  plies per rollout, candidates per ply, probes per rollout, on the 60 bench
  positions at 400 iterations and on field boards at 60.
- **Field boards:** the final stored rows of four production `expert` games
  of 2026-11-21, pulled read-only by `field-position.mjs` and kept out of the
  repository: the two Gecko games of that day and two slow Chromium games.

| board      | engine of the game | stored row | turn | permanents |
| ---------- | ------------------ | ---------- | ---- | ---------- |
| `jh7396nx` | Gecko              | seq 290    | 18   | 21         |
| `jh73x8ad` | Gecko              | seq 487    | 22   | 30         |
| `jh71n516` | Chromium           | seq 341    | 15   | 26         |
| `jh7ba584` | Chromium           | seq 249    | 14   | 21         |

- **Speed:** on the field boards, `run-rollout.mjs speed`: every policy at a
  fixed iteration count on the process CPU clock in one Node process,
  interleaved rounds, the first discarded. At 20 iterations the ratio is the
  median of three measured rounds; at 60 iterations two rounds were measured
  and the table gives their mean (the script prints the lower of the two,
  0.00–0.04 under it). In browsers, `run-rollout-browsers.mjs`: blade
  positions and one field board in Chromium and Firefox on the wall clock, on
  the page's main thread, policies interleaved within each round, the ratio
  per position the median of three rounds; the blade positions and the field
  board are summarised apart. No speed reading was taken while the quality
  slices ran.
- **Quality** (`run-rollout.mjs blade`): the blade runner's own expectation
  check (`runBladeScenario`) on every `must` entry (634 at this sha), one seed
  per entry (its first declared), iterations only, so every arm is
  deterministic. Three runs:
    - _Declared budgets:_ each entry at its declared budget T under every
      policy (**equal iterations**), then every non-base policy again at
      **equal time**: T × `base`'s CPU per COMPLETED iteration ÷ the policy's,
      both read in the same process back to back, at most 20× T. Per completed
      iteration, because a blade search stops early once its root's pick is
      settled. The CPU read is the whole blade call, the scenario's build and
      the root's enumeration included, not the search alone: that pulls the
      factor towards 1, so an equal-time arm is given too few iterations
      rather than too many, and CPU noise can push the factor under 1 (the
      reading is conservative for the cheaper policies). Each entry is
      searched once untimed first (an entry's first search runs 10–60%
      slower, its cards' code cold) and the timed arms rotate their order by
      entry.
    - _Gecko's field budget, B = 94_ (`field-reading-after-engine-changes.md`:
      what a Gecko search completed under the 3300 ms cap) and _B = 236_ (the
      same field rate under today's 8300 ms cap, a projection): every entry at
      B under every policy, then each non-base policy at B × its
      **field-board** speed-up in V8 (§ 2's 20-iteration reading: `topk:2`
      2.22, `topk:3` 2.09, `prefix:3` 2.02, `cap:16` 1.68, `prefix:0` 3.71).
      The two `topk` policies are run a second time at § 2's 60-iteration
      reading (2.14 and 1.78). `topk:4` is run at its own two readings (1.76
      and 1.55), `epsilon:1` at 4.13 (its 60-iteration reading, 4.04, would
      search 2% fewer iterations and was not run). A factor is the median over the four boards of
      1 ÷ the board's unrounded ratio, the mean of the two middle boards. A
      blade board's few probes would understate what a policy buys in the
      field, where that budget is spent.

    A **flip** is an entry green under `base` and red under the policy; a
    **fix** the reverse; **net** is fixes − flips. Forced entries (no rollout
    under `base`) are left out. Because one seed per entry is one draw, each
    run is repeated under `reseed` at the same iterations: its flips and
    fixes are what the dice alone move, the floor the equal-iterations rows
    are read against. At B = 94 `reseed` is also run at `topk:3`'s two
    equal-time counts (196 and 167 iterations): today's policy given the
    iterations a cheaper policy would complete, the reference the equal-time
    rows are read against. No such run was made at B = 236.

## Results

### 1. The split: where an iteration goes

`base`, V8, 500 µs sampling; blade positions at 400 iterations (the search
stops early when the root settles), field boards at 100. Shares of the
search's samples, %. MacBook, `f98284f5b`, 2026-11-22, load about 75 (the
quality slices were running: shares hold under load, the ms column does not).

| position                                  | iterations | ms / iteration | descent | rollout | of it: probes | apply | enumerate | rest | gc   |
| ----------------------------------------- | ---------- | -------------- | ------- | ------- | ------------- | ----- | --------- | ---- | ---- |
| blade 0 (conspire copy)                   | 400        | 4.0            | 41.4    | 50.8    | 20.3          | 20.7  | 0.7       | 9.1  | 7.7  |
| blade 11 (depletion land)                 | 337        | 2.9            | 51.3    | 35.1    | 10.2          | 13.7  | 1.2       | 10.0 | 13.7 |
| blade 40 (charter fetch)                  | 324        | 6.6            | 60.0    | 31.7    | 9.9           | 11.9  | 4.4       | 5.5  | 8.4  |
| blade 54 (training lethal)                | 257        | 2.7            | 41.1    | 43.7    | 19.5          | 16.9  | 1.2       | 6.1  | 15.1 |
| field `jh7396nx` (turn 18, 21 permanents) | 100        | 78.7           | 11.0    | 80.8    | **61.7**      | 8.1   | 8.0       | 3.0  | 8.1  |
| field `jh73x8ad` (turn 22, 30 permanents) | 100        | 285.3          | 6.2     | 88.1    | **72.2**      | 4.5   | 9.4       | 2.0  | 5.7  |
| field `jh71n516` (turn 15, 26 permanents) | 100        | 198.6          | 4.0     | 92.5    | **72.6**      | 8.2   | 8.5       | 3.2  | 3.6  |
| field `jh7ba584` (turn 14, 21 permanents) | 100        | 180.7          | 7.2     | 88.1    | **69.6**      | 5.0   | 8.6       | 4.9  | 4.7  |

**Counts** (`base`, no profiler). The 53 of the 60 bench positions with a
search, at 400 iterations, p10 / median / p90 over positions; the field
boards at 60 iterations. MacBook, `f98284f5b`, 2026-11-22; the blade CPU
figure was read at load 50–77 and is indicative.

| reading                            | blade (53)         | `jh7396nx` | `jh73x8ad` | `jh71n516` | `jh7ba584` |
| ---------------------------------- | ------------------ | ---------- | ---------- | ---------- | ---------- |
| plies per rollout (mean)           | 13.8 / 19.2 / 25.2 | 27.6       | 38.6       | 44.0       | 44.1       |
| share of plies a forced pass       | 0.17 / 0.87 / 0.89 | 0          | 0          | 0          | 0          |
| candidates per played ply          | 1.20 / 1.74 / 2.27 | 2.63       | 3.83       | 2.41       | 2.13       |
| greedy (probing) plies per rollout | 0.88 / 1.31 / 2.17 | 7.5        | 12.3       | 9.3        | 9.3        |
| candidates per greedy ply          | 2.05 / 2.18 / 3.28 | 5.9        | 8.1        | 6.2        | 5.2        |
| probes per rollout                 | 1.9 / 2.9 / 7.1    | 44         | 99         | 57         | 48         |
| CPU ms per iteration               | 1.2 / 2.6 / 4.8    | § 2        | § 2        | § 2        | § 2        |

**What the split says.** On a blade board most rollout plies are forced passes
(no enumeration, no probe), so the policy probes about three candidates per
rollout and the tree's own work dominates: the probes are 10–20% of the
search, the descent 41–60%. Inside the descent (blade 54, inclusive shares of
the whole search): the tree's moves through the engine 17.2%, the per-node
move enumeration for each sampled world (`keyedMovesFor`) 9.4%, of which
`enumerateDoomedManaFloatMoves` 6.8%, the expansion's priors
(`computeActionPriors`) 6.1%. On a field board no ply takes the forced-pass
shortcut: every ply enumerates, a fifth to a third of them probe 5.2–8.1
candidates each, and the probes are **62–73% of the search**; the descent is
4–11%. The probes are densest at the start of a search: the first 20
iterations on `jh7396nx` average 85 probes per rollout, the first 60 average
44, because the first rollouts start one move under the root, in the turn
with the most options.

### 2. Speed: what each candidate buys

**Field boards, V8, CPU per iteration ÷ `base`** (`run-rollout.mjs speed`;
`base`'s own CPU per iteration in brackets; the last column is the median
over the four boards of 1 ÷ the unrounded ratio, the mean of the two middle
boards). MacBook, `f98284f5b`, 2026-11-22.

The first 20 iterations of a search (three measured rounds within ±0.03 of
each other, load 15–22):

| policy        | `jh7396nx`   | `jh73x8ad`    | `jh71n516`    | `jh7ba584`    | speed-up, median |
| ------------- | ------------ | ------------- | ------------- | ------------- | ---------------- |
| `base`        | 1.00 (84 ms) | 1.00 (260 ms) | 1.00 (185 ms) | 1.00 (162 ms) | —                |
| `topk:2`      | 0.46         | 0.45          | 0.37          | 0.47          | 2.22×            |
| `topk:3`      | 0.43         | 0.54          | 0.42          | 0.64          | 2.09×            |
| `topk:4` ¹    | 0.46         | 0.60          | 0.54          | 0.71          | 1.76×            |
| `prefix:3`    | 0.59         | 0.42          | 0.30          | 0.78          | 2.02×            |
| `cap:16`      | 0.83         | 0.60          | 0.30          | 0.59          | 1.68×            |
| `prefix:0`    | 0.27         | 0.27          | 0.18          | 0.33          | 3.71×            |
| `epsilon:1` ³ | 0.22         | 0.27          | 0.16          | 0.32          | 4.13×            |

The first 60 iterations (the mean of two measured rounds within ±0.04 of
each other, load 12–24):

| policy        | `jh7396nx`   | `jh73x8ad`    | `jh71n516`    | `jh7ba584`    | speed-up, median | probes per rollout |
| ------------- | ------------ | ------------- | ------------- | ------------- | ---------------- | ------------------ |
| `base`        | 1.00 (48 ms) | 1.00 (233 ms) | 1.00 (145 ms) | 1.00 (140 ms) | —                | 44 – 99            |
| `topk:2`      | 0.62         | 0.41          | 0.47          | 0.47          | 2.14×            | 14 – 26            |
| `topk:3`      | 0.64         | 0.50          | 0.54          | 0.59          | 1.78×            | 18 – 37            |
| `topk:4` ¹    | 0.68         | 0.63          | 0.65          | 0.65          | 1.55×            | 22 – 45            |
| `prefix:3`    | 0.61         | 0.33          | 0.46          | 0.65          | 1.92×            | 19 – 21            |
| `cap:16`      | 0.82         | 0.42          | 0.35          | 0.57          | 2.08×            | 22 – 40            |
| `prefix:0`    | 0.31         | 0.22          | 0.23          | 0.27          | 4.07×            | 0                  |
| `epsilon:1` ³ | 0.31         | 0.21          | 0.22          | 0.29          | 4.04×            | 0                  |

¹ `topk:4`, the reference the owner asked for (§ 6), was read in a second
session the same day at load 53–88, with `topk:3` re-read beside it: 0.41 /
0.54 / 0.44 / 0.67 (2.07×) at 20 iterations and 0.64 / 0.46 / 0.56 / 0.53
(1.83×) at 60, against the 2.09× and 1.78× of the first session.

³ `epsilon:1`, the faithful random playout, was read in a third session the
same day, at `66c88010b4`: the base had gained a probe counter inside
`selectRolloutMove` (PR #10452), the seam still matched once, the search
picked the same moves as at `f98284f5b` on the positions compared, and `base`
read the same red entries in § 3 (0, 17 and 8). Load 28–49, with `topk:3`
re-read beside it (2.00× and 1.74×) and `prefix:0` (4.32× and 4.10×). It was
not read in a browser.

Every policy but `cap:16` keeps the rollout's length (28–46 plies); `cap:16`
plays 14–16. The two iteration counts bracket a field search on such a board:
at these rates `base` completes between 36 and 173 iterations in 8.3 s.

**Browsers, wall clock ÷ `base`** (`run-rollout-browsers.mjs`, three measured
rounds, each position's ratio the median of its rounds; blade: positions 0,
11, 40 and 54 at 200 iterations, the nearest-rank median over the four as the
script prints it, range in brackets, load 29–36; field: each board's first
10 iterations, one run per board, load 7–9). MacBook,
`f98284f5b`, 2026-11-22, Playwright's Chromium 151 and Firefox 153, the
search on the page's main thread.

| policy     | Chromium, blade  | Chromium, `jh7396nx` | Chromium, `jh71n516` | Firefox, blade   | Firefox, `jh7396nx` | Firefox, `jh71n516` |
| ---------- | ---------------- | -------------------- | -------------------- | ---------------- | ------------------- | ------------------- |
| `topk:2`   | 0.97 (0.89–1.01) | 0.30                 | 0.45                 | 1.01 (0.93–1.04) | 0.34                | 0.44                |
| `topk:3`   | 0.98 (0.91–1.01) | 0.29                 | 0.52                 | 0.98 (0.94–1.03) | 0.35                | 0.52                |
| `topk:4` ² | 0.93 (0.92–0.97) | 0.35                 | 0.68                 | —                | —                   | —                   |
| `prefix:3` | 1.01 (0.99–1.02) | 0.51                 | 0.33                 | 0.99 (0.95–1.08) | 0.52                | 0.34                |
| `cap:16`   | 0.90 (0.75–0.92) | 0.74                 | 0.38                 | 0.88 (0.81–0.93) | 0.75                | 0.40                |
| `prefix:0` | 0.74 (0.71–0.86) | 0.18                 | 0.23                 | 0.79 (0.76–0.89) | 0.20                | 0.23                |

² `topk:4` was read in the second session at load 77–96, with `topk:3`
beside it (Chromium: 0.96 on the blade positions, 0.29 and 0.48 on the two
boards). Firefox's page was unreadable at that load (its blade ratios ranged
from 0.73 to 1.59) and is left out.

`base` on the two field boards: 104–114 and 88–93 ms per iteration in
Chromium, 117–121 and 123–132 in Firefox. The ratio is the reading: a
headless Firefox page's main thread runs at a low scheduler priority on this
machine, so the milliseconds are not an engine comparison. Ten iterations are
the probe-densest part of a search (§ 1), which is why these field ratios sit
below the 20- and 60-iteration ones above: `topk:2` reads 2.2–3.3× in
Chromium and 2.3–2.9× in Firefox, `topk:3` 1.9–3.4× and 1.9–2.9×. The two
browsers agree with each other to within 0.06 on every policy and board; no
browser run at 20 or 60 iterations was made, so the V8 ranges are not
confirmed in a browser at those counts.

**Blade boards** read the same way through the quality run's own CPU times
(§ 3, declared budgets, equal iterations, CPU ÷ `base` at p10 / median / p90
over 574 entries): `topk:2` 0.83 / 0.97 / 1.07, `topk:3` 0.85 / 0.99 / 1.10,
`prefix:3` 0.81 / 0.98 / 1.09, `cap:16` 0.67 / 0.86 / 0.99, `prefix:0` 0.59 /
0.80 / 0.93.

**Verdict.** No policy that still probes buys the order of magnitude. No
probe at all is the ceiling, filtered or not: `epsilon:1` is 3.1–6.1× faster
per iteration on a field board and `prefix:0` 3.0–5.7×, about 4× at the
median. In V8, over a search's first 20 to 60
iterations, `topk:2` buys 1.6–2.7× (median 2.1–2.2×) and `topk:3` 1.6–2.4×
(median 1.8–2.1×). Over a board's first 10 iterations the browsers read more,
2.2–3.3× and 1.9–3.4×, Chromium and Firefox within 0.06 of each other. On a
blade board, where the probes are a tenth to a fifth of the search, `topk`
buys 1–3%. A shorter rollout (`cap:16`) cuts 60% of the plies
and buys 1.2–3.4×, unevenly: the probes sit in the turn the rollout starts
in, so it pays only on the boards whose later plies still probe.

### 3. Quality: what each candidate loses

634 `must` entries at `f98284f5b`, 574 of them with a search (60 are forced),
one seed each. MacBook, 2026-11-22. `reseed` is the dice alone: today's
policy on another random stream.

**Declared budgets** (each entry's own: of the 634, 443 declare 400
iterations, 126 declare 200 and the other 65 between 1 and 2000). `base` is
green on all 574 searched, so nothing can be fixed.

| policy      | flips, equal iterations | flips, equal time | iterations at equal time ÷ T, median |
| ----------- | ----------------------- | ----------------- | ------------------------------------ |
| `reseed`    | 0                       | 0                 | 1.00                                 |
| `topk:3`    | 0                       | 1                 | 1.01                                 |
| `topk:4`    | 0                       | 0                 | 1.00                                 |
| `topk:2`    | 2                       | 3                 | 1.03                                 |
| `prefix:3`  | 7                       | 7                 | 1.02                                 |
| `prefix:0`  | 11                      | 12                | 1.25                                 |
| `epsilon:1` | 4                       | 4                 | 1.25                                 |
| `cap:16`    | 14                      | 14                | 1.17                                 |

**Gecko's field budgets.** Equal time is B × the policy's field speed-up.
Every `topk` policy is run at both of its readings of § 2: the 20-iteration
factor first, the 60-iteration one second. A cell is the red entries, with
flips / fixes in brackets and the iterations searched after "at". The
`reseed` row's equal-time cell is today's policy, on another random stream,
at `topk:3`'s two iteration counts.

| policy      | B = 94, equal iterations | B = 94, equal time                            | B = 236, equal iterations | B = 236, equal time                 |
| ----------- | ------------------------ | --------------------------------------------- | ------------------------- | ----------------------------------- |
| `base`      | 17                       | 17                                            | 8                         | 8                                   |
| `reseed`    | 16 (6 / 7)               | 6 (2 / 13) at 196 · 8 (3 / 12) at 167         | 4 (0 / 4)                 | not run                             |
| `topk:2`    | 15 (3 / 5)               | **8** (4 / 13) at 209 · **7** (4 / 14) at 201 | 8 (2 / 2)                 | 8 (6 / 6) at 524 · 4 (3 / 7) at 505 |
| `topk:3`    | 21 (4 / 0)               | **9** (3 / 11) at 196 · **13** (5 / 9) at 167 | 8 (2 / 2)                 | 5 (2 / 5) at 493 · 3 (0 / 5) at 420 |
| `topk:4`    | 20 (3 / 0)               | 17 (10 / 10) at 165 · 14 (7 / 10) at 146      | 7 (1 / 2)                 | 3 (0 / 5) at 415 · 2 (0 / 6) at 366 |
| `prefix:3`  | 21 (6 / 2)               | 14 (9 / 12) at 190                            | 13 (6 / 1)                | 8 (5 / 5) at 477                    |
| `cap:16`    | 28 (17 / 6)              | 13 (8 / 12) at 158                            | 10 (7 / 5)                | 12 (9 / 5) at 396                   |
| `prefix:0`  | 21 (13 / 9)              | 12 (10 / 15) at 349                           | 14 (11 / 5)               | 18 (16 / 6) at 876                  |
| `epsilon:1` | 15 (7 / 9)               | 6 (4 / 15) at 388                             | 8 (5 / 5)                 | 10 (8 / 6) at 975                   |

**What the tables say.**

- **`topk:3` loses nothing where iterations are plentiful.** 0 flips of 574
  at the declared budgets, the dice's own count. Its one flip at equal time
  (a redirection-shield entry) is a search run at 187 iterations instead of
  the entry's 200: the equal-time factor is read on the whole blade call
  (Method), and on that entry it read below 1. At 200 it is green.
- **`topk:2` loses one tested decision in every arm.** "Holds Emperor of
  Bones' Adapt in main 1 for the beginning-of-combat exile of Atraxa" is red
  under `topk:2` in all eight of its arms (the declared budget, 94 and 236,
  at equal iterations and at every equal-time count) and green in every arm
  of `base`, `reseed` and `topk:3`. The Bot holds Emperor of Bones and five Swamps in its first
  main phase; Atraxa lies in the opponent's graveyard. The tested play is to
  pass: the Emperor's trigger at the beginning of combat exiles Atraxa, and
  Adapt then puts it onto the battlefield. Under `topk:2` the Bot activates
  Adapt at once, with nothing exiled. The likely reason, not traced here: a
  static score cannot tell two candidates of one kind apart, so among several
  choices of the same kind it keeps the first in enumeration order, and the
  playout that should exile Atraxa and adapt never does. Its other flip at
  the declared budgets (Blood Moon cast against nonbasic lands) is red at 400
  and 417 iterations and green at 94, 209, 236 and 524: an entry the blade
  already re-seeded once for noise.
- **At Gecko's 94 iterations the gain is the extra iterations'.** At equal
  iterations `topk` moves fewer entries than the dice do: `topk:2` flips 3
  and fixes 5, `topk:3` flips 4 and fixes none, where another random stream
  flips 6 and fixes 7. At equal time 17 red entries become 7–8 under `topk:2`
  and 9–13 under `topk:3`. Today's policy on another random stream, given
  `topk:3`'s iteration counts, reads 6 and 8: what Gecko recovers is what
  about twice the iterations are worth, and `topk` is the way to complete
  them in the same time. `base` itself needs 2.5 times the clock for that
  result (8 red at 236).
- **`topk:3` reads a few entries behind today's policy at equal iterations
  when iterations are scarce.** 21 red against the dice's 16 at 94
  iterations, 9 against 6 at 196, 13 against 8 at 167: three to five entries
  each time, inside what one seed can move each time, on the same side every
  time. The every-seed census settles whether that is a cost (Not measured).
- **At 236 there is nothing left to claim from one seed.** The dice alone
  move `base`'s 8 red entries to 4. `topk` at equal time reads 3–8, and the
  spread between its two iteration counts (0 against 2 flips for `topk:3`, 3
  against 6 for `topk:2`) is as wide as any difference from `base`. No
  `reseed` was run at those equal-time counts, so the dice's floor there is
  not measured.
- **K = 4, the owner's reference, is slower than K = 3 and keeps no more.**
  Probing `pass` and three candidates is 1.76× faster than today at 20
  iterations and 1.55× at 60, where K = 3 read 2.07× and 1.83× in the same
  session. Like K = 3 it flips nothing at the declared budgets. At Gecko's
  94 iterations and equal time it leaves 14–17 red entries where K = 3 leaves
  9–13: the iterations it gives up cost more than the extra candidate
  recovers. At 236 it reads 2–3 red where K = 3 reads 3–5, both inside what
  the dice alone move (8 to 4). K = 4 is behind K = 3 at one budget and not
  separable from it at the other. On the blade's narrow boards it cuts even
  less than K = 3 does: 13–15% of the probes, more than a quarter on about 40
  entries.
- **The faithful random playout is the fastest arm, ahead of `topk:3` when
  iterations are scarcest and behind it otherwise.** `epsilon:1` is about 4×
  faster than today on the field boards. At the declared budgets it flips 4
  entries where the dice flip none: Monastery Swiftspear holding the instant,
  and the three held-answer entries, which it loses in every one of its six
  arms. In those the opponent has cast Stone Rain on the Bot's Volcanic
  Island and has no card left; the Bot holds a counterspell, the tested play
  is to counter, and the Bot passes. The filters account for the rest of
  `prefix:0`'s eleven: the five sacrifice-outlet entries, Armageddon and Oko
  are green under `epsilon:1`. Against `topk:3` at equal time it is ahead at
  Gecko's 94 iterations (6 red entries against 9–13; today's policy given 196
  iterations also reads 6) and behind at 236 (10 against 3–5, with 8 flips
  where `topk:3` has 0–2). Four times the iterations are worth the most when
  iterations are scarcest; once they are not, what is left is the playout's
  own quality.
- **A shorter rollout and the unfiltered random playout lose classes of
  decisions**, at the declared budgets where the dice flip nothing.
  `prefix:0` and `prefix:3` lose five sacrifice-outlet reachability entries:
  a random playout sacrifices its own board through the outlet. That loss is
  at least partly the bench's own doing: the rollout's own random draw never
  takes a sacrifice conversion (the filters of issue #4261), and `prefix`
  draws from every candidate (Method). `prefix:0` also loses three
  held-answer entries, as the faithful playout does. `cap:16` loses 14, the held answers and the
  hold-or-act entries among them (Snapcaster Mage held on an empty graveyard,
  Mana Drain held, Monastery Swiftspear holding the instant): a rollout cut
  before the round completes scores the Bot's action before the opponent's
  reply, the bias ADR 0015 removed. At 236 and equal time `prefix:0` is the
  worst arm (18 red against 8) with 876 iterations: more iterations of an
  unfiltered random playout do not buy back what it costs.
- **The blade tests the cut more lightly than the field applies it.** A blade
  board is narrow (2.2 candidates per probing ply at the median, § 1), so
  `topk:3` drops 18% of the probes over the 574 entries and more than a
  quarter of them on only 59 entries; `topk:2` drops 27%, and more than a
  quarter on 122. On the four field boards `topk:3` drops 55–63% of the
  probes. "No flip" is therefore a strong statement about narrow boards and a
  thin one about wide ones (Not measured).
- **Dated 2026-11-23, at `987c6995c0`** (issue #10631, MacBook, `blade:census`
  of the `must` tier at declared budgets, 3105 searches, 0 red; counted by the
  search's own rollout width seam, `ai/rolloutWidth.ts`, not by the bench):
  candidates per probing ply, each entry's mean read over entries, **before**
  the five wide-board entries p50 2.16 / p90 3.40 / mean 2.55 (636 entries;
  pooled over every probing ply 2.76, declaration plies 21.4%), **after**
  p50 2.16 / p90 3.51 / mean 2.58 (641; pooled 2.80, 21.7%). The five read
  5.84 at the median of their means (pooled 5.82, p90 16, declaration plies
  52%): field width, on five positions out of 641.
- **Dated 2026-11-24, at `60d692e6d7`** (issue #10631 re-landed on a base
  that moved; same census, 3156 searches, 0 red): per-entry means p50 2.16 /
  p90 3.54 / mean 2.59 over 650 entries (pooled 2.85, declaration plies 21%).
  The one-attacker entry now attacks with a shadow creature at 800
  iterations; its own width reads 6.29 mean, p50 3, p90 8.

### 4. The probe memo

`memo-count` on the same searches as § 1's counts: of 100% of greedy plies,
the share whose key was already seen in the same search. MacBook,
`f98284f5b`, 2026-11-22.

| key                              | blade (53 positions), pooled | p10 / median / p90 | field boards, pooled | per board             |
| -------------------------------- | ---------------------------- | ------------------ | -------------------- | --------------------- |
| exact state + mover + candidates | 0.3%                         | 0 / 0 / 0          | 0%                   | 0 / 0 / 0 / 0         |
| the same, libraries left out     | 12.6%                        | 4% / 10% / 28%     | 3.8%                 | 4.2% / 9.4% / 0% / 0% |

Each iteration determinizes the hidden cards afresh, so a rollout ply's exact
state almost never recurs; without the libraries, a blade board's short
forced lines do recur, but those are the boards where the probes are 10–20%
of the search, so the memo could win at most 12.6% of that, about 2%,
against the cost of building a key (a `JSON.stringify` of the state per ply).
On the field boards the library-blind key recurs on 0–9% of the greedy plies.
**Rejected without a quality run.**

## 5. Recommendation

**Build `topk:3` as the rollout's policy**, in an implementation slice
through `/bot-change`.

- **Shape.** On a ply with more than three candidates the greedy pick probes
  `pass` and the two best by the static kind score; a ply with three or fewer
  is unchanged. Nothing above the rollout changes: the tree, the root's rules
  and the horizon of ADR 0015 stay as they are.
- **What it buys.** 1.6–2.4× the iterations on late boards in V8, over a
  search's first 20 to 60 iterations (1.9–3.4× in the two browsers over the
  first 10); 1–3% on early ones. It is the one candidate here that is faster
  and loses no tested decision at the declared budgets.
- **What the slice still owes.** The full-seed census (`blade:census`) at the
  declared and field budgets: this note reads one seed per entry. The change
  moves every rollout's random stream, so entries pinned by noise will move
  as they do under `reseed` (6 flips and 7 fixes of 574 at 94 iterations,
  none at the declared budgets). `must` entries on wide boards, five to eight
  candidates on a ply, where the cut actually bites and the blade has few;
  the Emperor of Bones entry already separates K = 2 from K = 3. An ADR
  amending ADR 0021, whose rollout policy probes every candidate.

**Not K = 2.** It is 6–20% faster than K = 3 and recovers one to six more
entries at Gecko's 94 iterations, but it loses a tested decision at every
budget, the declared ones included. A rank that reads what a move does might
keep that decision at K = 2 (Not measured).

**K = 4 is the reference, not the choice.** It is 15% slower than K = 3 on
the field boards (1.76× against 2.07×, 1.55× against 1.83×), flips nothing at
the declared budgets either, and is behind K = 3 at Gecko's 94 iterations and
equal time (14–17 red entries against 9–13). Its lower reading at 236 (2–3
against 3–5) is inside the dice.

**Not a shorter rollout, not a memo, not random playouts.** `cap:16` brings
back the action bias and the memo's key does not recur. The rollout's own
random playout (`epsilon:1`) is the fastest arm, about 4×, and at Gecko's 94
iterations it recovers more than `topk:3` at equal time (6 red entries
against 9–13). It is not the choice: it loses the held-answer decisions at
every budget, the declared ones included, and at 236 iterations, what today's
cap gives Gecko, it is behind `topk:3` at equal time (10 red against 3–5).
Random playouts would still pay only in searches starved well under 100
iterations; how many of those the field has is the pooled reading the
telemetry of issue #10321 is for (Not measured).

**It is one factor of about two, not the target.** On the four field boards
V8 completes 36–173 iterations in 8.3 s today and would complete about
70–270 with `topk:3`. The rest has to come from levers that compose with it:
a cheaper probe (incremental evaluation, Not measured), the time the Worker
already has (`brain-pondering-tree-reuse.md`, ruling pending) and the cores
it already has (issue #10450).

## 6. The owner's ruling

**Ruled on 2026-11-22**, in an attended session. The first pass of this note
was an unattended `afk-pass` job; the measurement was finished and put to the
owner the same day. The three questions, and the owner's words:

1. **Build `topk:3`** (the rollout probes `pass` and the two best-ranked
   candidates instead of every candidate) as an implementation slice under
   PRD issue #10017? _"topk:3 si"._
2. **K = 3 as recommended, or K = 2?** _"3 mosse. magari testerei anche con 4
   per avere un riferimento in piu'. 2 mi sembra troppo tranciante."_ K = 3 is
   the decision. K = 4 was measured as the reference asked for: the `topk:4`
   rows of § 2 and § 3. It is slower than K = 3 and keeps no more decisions,
   so nothing in it reopens the choice.
3. **A new ADR amending ADR 0021** (the rollout's default policy no longer
   probes every candidate)? _"adr si"._

The implementation slice is issue #10473, under PRD issue #10017, shipped by
PR #10613 (ADR 0184). It keeps the decline (`pass`, or the empty declaration)
and, on a declaration ply, the widest declaration; on an attack ply the third
probe is the strongest creature attacking alone. ADR 0184 has the census of
the alternatives. The bench's `shipped` policy runs
it, and every policy above keeps probing every candidate.

## 7. The field reading after release (issue #10612)

> **Dated:** 2026-11-27, read at base tip `b9549cbb4f` from Sentry's log
> explorer (`message:"bot search"`, org `filippo-donadoni`), every row of the
> last eight days read one by one. Times are Rome local (CET).

**Verdict up front.** The field cannot make this reading. The release window
before the cut holds three games, all Chromium; Gecko has none before, WebKit
and the iPhone have none in either window. On the face of the Chromium
numbers all three expectations fail: probes per iteration rose, the time per
probe rose by more than a quarter, iterations per search fell. That release
also carried 52 other commits on the Bot's paths. Three games, one board mix,
and a bundled release cannot attribute any of it to ADR 0184. The lab reading
of § 2 and § 3 stands as the evidence for the cut. Waiting does not help
either: the window before is closed and will gain no more games.

**The windows** (GitHub Production deployments):

- **Before:** `b1e76567e8`, Production from 2026-11-22 18:27 to 2026-11-26
  18:22. It is the first release carrying the two keys (PR #10452): no
  earlier report has them, so no earlier release can widen this window. It
  is also the last release without ADR 0184 (`ae09bfe927` is not its
  ancestor).
- **After:** `b42b609be5`, the first release carrying ADR 0184 (PR #10613),
  Production from 2026-11-26 18:22 to 2026-11-27 19:59, when `3a8a8e465c`
  replaced it. That is 25.6 hours, not the few days the issue asked for.
- **One game straddles the deploy.** Game `jh725ad4` flushed a report 10 s
  after the deploy (8 searches, 20.6 probes per iteration, 0.487 ms per probe)
  and a second one 3 minutes later (9 searches, 16.6, 0.845). The first comes
  from a page loaded before the deploy, so from the old bundle; it is left
  out of both windows. The second is counted after. Counting the first before
  moves Chromium's p50 before from 6.1 to 13.4 probes per iteration and does
  not change the direction of any row.

**The reading.** Each cell is the median over a window's games of the
per-game `p50`, then the range. Iterations per search is
`iterations.completed ÷ searches` per game. `iterations.requested` is 1320 per
search in every game of both windows, so the request did not move.

| family (desktop) | window   | games | searches | `probesPerIteration.p50` | `msPerProbe.p50`    | iterations per search |
| ---------------- | -------- | ----- | -------- | ------------------------ | ------------------- | --------------------- |
| Chromium         | `b1e765` | 3     | 75       | 6.1 (6.1–79.9)           | 0.589 (0.453–0.651) | 1232 (464–1273)       |
| Chromium         | `b42b60` | 11    | 270      | 16.6 (6.7–23.2)          | 0.767 (0.523–1.383) | 743 (539–1109)        |
| Gecko            | `b1e765` | 0     | —        | —                        | —                   | —                     |
| Gecko            | `b42b60` | 3     | 63       | 7.7 (6.9–8.1)            | 0.990 (0.819–1.002) | 934 (862–948)         |
| WebKit           | both     | 0     | —        | —                        | —                   | —                     |
| iPhone           | both     | 0     | —        | —                        | —                   | —                     |

Every game in both windows reported `device.mobile: false`. Chromium is
macOS in every game except two Windows games after.

**Did the expectation hold, family by family?**

- **Chromium: not on its face, and not readable.** Probes per iteration
  were expected to fall by a fifth to three fifths. They rose 2.7× (6.1 →
  16.6). The time per probe was expected to rise by up to a quarter. It rose
  30% (0.589 → 0.767). Iterations per search were expected to rise. They fell
  40% (1232 → 743). With three games before, one of them at 79.9 probes per
  iteration, the median before is a single game, and probes per iteration
  depend first on how wide the boards a game reached are (§ 1). The release
  after also shipped tree reuse (ADR 0185, PR #10622), pondering (ADR 0185
  Amendment I, PR #10660), the Verdict judge on client Workers of its own
  (PR #10768) and the rollout's stop at the search's cap (PR #10446). All
  four touch what a search completes and what its time is divided by; the
  Verdict Workers also compete for the cores the search runs on. That is
  four of the 52 commits on the Bot's paths between the two shas.
- **Gecko: no reading.** There are no Gecko games before. Three games after
  read 6.9–8.1 probes per iteration and 862–948 iterations per search. The
  premise that Gecko is the starved family (94 iterations per search under
  the 3300 ms cap, `field-reading-after-engine-changes.md`) is not what these
  three games show. Five Gecko reports (three games) of 2026-11-20 → 21, on
  earlier releases without the keys, read 39–185 iterations per search, so something between
  those releases and `b42b609be5` moved Gecko's rate by about an order of
  magnitude. This note does not say what.
- **WebKit, iPhone: no reading.** No game in either window.

**The pooled share of probe-heavy searches: not readable from these keys.**
A per-game `p50` bounds the share from one side only: a game whose median
search reads below a threshold has fewer than half its searches above it. The
four late field boards of § 1 read 44–99 probes per rollout before the cut.
In 16 of the 17 games of both windows the median search reads 23.2 or less,
so in those games fewer than half the searches were late-board-heavy by that
measure. The one exception is game `jh72xn9k` before the cut, at 79.9. After
the cut the same boards would read about 16–45, so a `p50` of 16.6–23.2 (6 of
the 11 Chromium games after) no longer separates a probe-heavy search from an
ordinary one. Reading the share needs a per-search distribution in the
report: a `p90`, or the count of searches above a threshold (Not measured).

**Method notes.** Sentry's aggregate queries filtered on `timestamp`
disagreed with the rows for the window before (8 reports from 1 game against
3 rows from 3 games), so every number here comes from the rows, read one by
one. The 8-day row count, 48, matches the unfiltered aggregate. Numeric
attributes are queried typed (`tags[probesPerIteration.p50,number]`); a bare
name fails as an unknown attribute.

## 8. The per-search tails: 400 per family and the probe-heavy share (issue #10994)

> **Dated:** 2026-11-30, read at release `ca33e600df` (Production from
> 2026-11-30 09:38 Rome, the first release carrying the per-search tail keys of
> issue #10993, PR #10995). Every row of Sentry's log explorer
> (`message:"bot search"`, org `filippo-donadoni`) from the deploy to 20:55
> Rome, read one by one: 12 reports, one per game, all at `expert`,
> `iterations.requested` = 1320 per search in every one. Times are Rome local.

**Verdict up front.**

1. **`expert` does not reach 400 per search at p10 on WebKit desktop or on
   Gecko.** WebKit desktop reads `iterations.p10` 210–265 over 4 games, Gecko
   245–328 on 4 of its 5 games. Only Chromium (2 games), the iPhone (1 game)
   and one short Gecko game clear 400, and every one of those is a game of 2–4
   searches: early boards only. On a game long enough to reach wide boards,
   no family has been seen to hold 400 at p10.
2. **Most searches of a long game are probe-heavy.** Pooled over all 242
   searches, 37–83% read 16 or more probes per iteration (the threshold
   below). That puts ADR 0184's pooled probe cut at about **32–55%**, against
   18% on the blade's narrow boards. The five owner games alone (32
   searches, short games) read 8–40% heavy, a cut of 21–36%.
3. **The Gecko jump holds.** All five Gecko games read 521–1068 iterations per
   search, against 39–185 on 2026-11-20 → 21. The 862–948 of § 7 does not hold
   on wide boards: the three long games read 521–555.

**Where the games came from.** The owner played five games: Chromium 12:20 and
17:36, Gecko 14:47 and 15:01, iPhone 19:09. The other seven were played by
script on the owner's MacBook (M1 Pro, `5-8` core bucket), between 18:45 and
20:53. A headed Playwright browser (WebKit 26.5, Firefox 153.0) played the human
seat through the UI against the client Bot on production, on a dedicated
account. The policy: play every castable card, target the opponent's
permanents first, attack with everything, never block. Decks: a Boros Energy
mirror for the first two WebKit games, then a Rakdos Aggro mirror (Modern Bo1)
for the rest. The second Boros game froze at turn 5 on a server bug, issue
#11358 (Dalkovan Encampment's `$warriors` capture is rejected by the persisted
state). It was conceded and its 15 searches are counted. The script's games are
wider and longer than the owner's (15–44 searches against 2–21), so they carry
the probe-heavy reading. They are aggro mirrors with a player who never
blocks, which is one board mix, not the field's.

**400 per search, per family.** `iterations.p10` is a game's leanest tenth of
searches by fresh iterations, `rootVisits.p10` the same counting the kept
tree (ADR 0185). Each cell is the median over games, then the range.
Iterations per search is `iterations.completed ÷ searches`.

| family (engine)      | games | searches | `iterations.p10` | `rootVisits.p10` | games ≥ 400 at p10 | iterations per search |
| -------------------- | ----- | -------- | ---------------- | ---------------- | ------------------ | --------------------- |
| Chromium (desktop)   | 2     | 5        | 853 (782–924)    | 853 (782–924)    | 2 of 2             | 1011 (969–1052)       |
| Gecko (desktop)      | 5     | 120      | 310 (245–737)    | 327 (275–1042)   | 1 of 5             | 555 (521–1068)        |
| WebKit (desktop)     | 4     | 115      | 217 (210–265)    | 252 (210–268)    | 0 of 4             | 512 (286–613)         |
| iPhone (WebKit, iOS) | 1     | 2        | 549              | 1320             | 1 of 1             | 935                   |

Per game, owner games marked ¹:

| game         | family   | searches | `iterations.p10` | `rootVisits.p10` | `probesPerIteration` p50 / p90 | iterations per search |
| ------------ | -------- | -------- | ---------------- | ---------------- | ------------------------------ | --------------------- |
| `jh7361sq` ¹ | Chromium | 3        | 782              | 782              | 12.1 / 18.2                    | 1052                  |
| `jh7bkg9f` ¹ | Chromium | 2        | 924              | 924              | 5.4 / 9.6                      | 969                   |
| `jh72wa4k` ¹ | Gecko    | 4        | 737              | 1042             | 7.7 / 9.5                      | 1068                  |
| `jh797wrq` ¹ | Gecko    | 21       | 245              | 287              | 10.0 / 25.8                    | 726                   |
| `jh79691s`   | Gecko    | 33       | 328              | 329              | 17.9 / 29.1                    | 555                   |
| `jh71pa3t`   | Gecko    | 22       | 275              | 275              | 24.5 / 37.8                    | 521                   |
| `jh7a4hqk`   | Gecko    | 40       | 310              | 327              | 17.4 / 27.4                    | 553                   |
| `jh78scdd`   | WebKit   | 44       | 213              | 238              | 12.6 / 25.4                    | 613                   |
| `jh7eyzmb`   | WebKit   | 15       | 265              | 265              | 16.4 / 22.5                    | 462                   |
| `jh75a040`   | WebKit   | 35       | 221              | 268              | 22.6 / 43.6                    | 561                   |
| `jh79g5tj`   | WebKit   | 21       | 210              | 210              | 32.7 / 49.6                    | 286                   |
| `jh7ff55m` ¹ | iPhone   | 2        | 549              | 1320             | 7.2 / 9.6                      | 935                   |

The iPhone row is one game of two searches, under the two-game floor:
indicative only. Its `rootVisits.p10` of 1320 is a kept tree that already held
the whole request. WebKit's 286 iterations per search (`jh79g5tj`) is the
widest game of the window (p50 32.7 probes per iteration).

**The probe-heavy share.** Threshold: **16 probes per iteration**, the bottom
of the range the four late field boards of § 1 read after ADR 0184's cut
(about 16–45, § 7). Each game falls in one band, read from its two
percentiles: `p50` ≥ 16 means at least half its searches are heavy; `p90` ≥ 16

> `p50`, between a tenth and a half; `p90` < 16, under a tenth. The pooled
> share sums each game's band bounds weighted by its searches.

| family   | games: ≥ ½ / ⅒–½ / < ⅒ | probesPerIteration `p50` (median, range) | `p90` (median, range) | pooled heavy share |
| -------- | ---------------------- | ---------------------------------------- | --------------------- | ------------------ |
| Chromium | 0 / 1 / 1              | 8.8 (5.4–12.1)                           | 13.9 (9.6–18.2)       | 6–34% of 5         |
| Gecko    | 3 / 1 / 1              | 17.4 (7.7–24.5)                          | 27.4 (9.5–37.8)       | 41–88% of 120      |
| WebKit   | 3 / 1 / 0              | 19.5 (12.6–32.7)                         | 34.5 (22.5–49.6)      | 35–81% of 115      |
| iPhone   | 0 / 0 / 1              | 7.2                                      | 9.6                   | 0–10% of 2         |
| all      | 6 / 3 / 3              |                                          |                       | **37–83% of 242**  |

**The pooled effect of ADR 0184.** § 3 reads `topk:3` dropping 55–63% of the
probes on the four late field boards and 18% over the blade's narrow ones.
Taking a heavy search at the field boards' cut and every other search at the
blade's: pooled cut = 18% + share × (55–63% − 18%). At 37–83% heavy that is
**32–55% of the probes**. On the owner's five games alone (8–40% heavy) it is
21–36%. Both readings assume a search below the threshold is cut like a
blade board and one above like a field board. Neither was measured per
search.

**Not measured here.**

- **Load.** The script's games ran on the same MacBook as its browser driver
  and whatever else the owner's machine was running. No load average was
  recorded. Desktop WebKit's 160 of `field-reading-after-engine-changes.md`
  was already read under load.
- **The release browsers.** Playwright's WebKit 26.5 is not Safari, and its
  Firefox 153.0 is not the release Firefox 160 (`gecko-search-gap.md`). Both
  ran in visible windows, so the hidden-tab throttle of that note does not
  apply. The Brain searches in a Worker either way.
- **A broader board mix.** Two aggro mirrors and a human seat that never
  blocks. A control or combo deck, or a seat that blocks, would move the
  heavy share.
- **The iPhone at length.** Its one game ended after two searches.

## Appendix: the first pass (Huawei runner, 2026-11-19)

An unattended pass measured the split and the speed on two other field
boards before it stopped. **Everything in this appendix is dated 2026-11-19,
at `0c7a640a2`, on the Huawei runner (Intel i7-8550U, 4 cores / 8 threads,
16 GB), load average 4–11, Node 24.21.0, Playwright 1.62.1.** The boards
(games `jh74q517`, seq 258, turn 14, 16 permanents; `jh7bkzta`, seq 217, turn
14, 14 permanents) were pulled for issue #10122 and stayed on that machine; a
third (`jh7a571m`, 83 permanents) did not finish 60 iterations in 7 minutes
and was dropped. The two machines' ratios agree; their milliseconds are not
comparable.

| reading (Huawei, 2026-11-19, `0c7a640a2`)      | `jh74q517` | `jh7bkzta` |
| ---------------------------------------------- | ---------- | ---------- |
| probes, share of the search (profile, 100 it.) | 72.9%      | 66.8%      |
| descent, share of the search                   | 9.9%       | 11.7%      |
| plies per rollout (60 iterations)              | 41.7       | 35.3       |
| greedy plies per rollout                       | 11.5       | 8.8        |
| candidates per greedy ply                      | 8.4        | 6.7        |
| probes per rollout                             | 96         | 59         |
| `base`, CPU ms per iteration (20 iterations)   | 358        | 214        |
| `topk:2`, CPU ÷ `base`                         | 0.47       | 0.73       |
| `topk:3`                                       | 0.57       | 0.78       |
| `prefix:3`                                     | 0.76       | 0.96       |
| `cap:16`                                       | 0.91       | 0.86       |
| `prefix:0`                                     | 0.25       | 0.36       |

In browsers on `jh7bkzta` at 10 iterations (two measured rounds), wall clock
÷ `base`: Chromium `topk:2` 0.49, `topk:3` 0.64, `prefix:3` 1.02, `cap:16`
0.90, `prefix:0` 0.31; Firefox 0.43, 0.62, 0.79, 0.80, 0.31. `base` was
240–309 ms per iteration in Chromium and 352–383 in Firefox.

## Not measured

- **The pooled field effect.** The field rate (28 iterations per second in
  Gecko) is an average over a game's boards. `topk` buys nothing on an early
  board and about 2× on a late one, so the pooled gain lies between and needs
  the share of a game's searches that are probe-heavy. The per-game `p50`
  keys of issue #10321 bound that share from one side only (§ 7). Issue
  #10993 adds the per-search tails that read it: `probesPerIteration.p90`
  (whether a game's searches reach the late-board level),
  `iterations.p10` and `rootVisits.p10` (the fresh iterations and the root
  visits of a game's leanest searches, against the owner's 400 per search,
  issue #10027). § 8 reads them on one release window (2026-11-30): the
  pooled cut is 32–55% on games dominated by scripted aggro mirrors. Still
  owed: the same reading on a broader board mix and on more iPhone games.
- **Quality on field-sized boards.** No Verdict exists for the four
  production boards, and the root move cannot stand in for one: at 60
  iterations `base` picks the same move as its own `reseed` on 2 of the 4
  boards, `topk:3` agrees with `base` on 2 of 4 and `topk:2` on 3 of 4. The
  blade's narrow boards carry the quality reading (§ 3, last bullet); wide
  `must` entries are the implementation slice's to add. Issue #10631 added
  the first five and the authoring check that admits them (`blade:probe`,
  § 3 dated line).
- **Every seed.** One seed per entry (the first declared), as issue #10135's
  quality run; `blade:census` runs each entry's own seeds. The `reseed` rows
  bound what one seed can hide, they do not replace the census: the
  implementation slice owes it. It also settles the three-to-five-entry gap
  between `topk:3` and today's policy at equal iterations under 200.
- **The dice at equal time, B = 236.** `reseed` was run at the equal-time
  iteration counts for B = 94 only.
- **The search's own CPU.** The equal-time factor at the declared budgets is
  read on the whole blade call, not on `searchWithTrace` alone (Method).
- **WebKit, and Gecko on more boards.** The browser reading covers two field
  boards at 10 iterations in Chromium and Firefox; the V8 one, four boards at
  20 and 60. `epsilon:1` was read in V8 only, and `topk:4` in Chromium only.
- **A smarter rank.** `topk`'s score reads only a move's kind, ties in
  enumeration order. Ranking by what the move does (the priors the tree
  already computes for its own expansion) might let K = 2 keep the decisions
  it loses here; its cost is part of what it would have to buy back.
- **Incremental evaluation.** Every probe evaluates its board from scratch,
  and the candidates of one ply share almost all of it: `evaluate` is 24–33%
  of the search on the field boards (sampled V8 profile, comment of
  2026-11-21 on issue #10134). Making each probe cheaper is a separate lever
  from making fewer of them, and the two compose. Not measured here.
- **The tree's own enumeration.** `enumerateDoomedManaFloatMoves` at 6.8% of
  a blade search is a per-iteration engine cost in the descent, not the
  policy's; it is outside this slice.
- **Games.** The blade's `must` tier is tested decisions, not strength over a
  game. No self-play was run (ADR 0138: the ladder is an unowed experiment).

## Reproduce

```bash
B=docs/research/scripts/brain-bench
node $B/run-rollout.mjs build /tmp/rollout.js
# 1. the split and the counts
node $B/profile-rollout.mjs /tmp/rollout.js /tmp/prof.json --iterations 400 0 11 40 54
node $B/profile-rollout.mjs /tmp/rollout.js /tmp/prof-field.json --iterations 100 field-jh7396nx.json
node $B/run-rollout.mjs counts /tmp/rollout.js /tmp/counts.json --iterations 400 [--policy memo-count]
node $B/run-rollout.mjs counts /tmp/rollout.js /tmp/counts-field.json --iterations 60 \
     --field-only --field field-jh7396nx.json [--policy memo-count]
# 2. speed: each of the four field fixtures, at 20 iterations (three rounds)
#    and at 60 (two rounds)
P=base,topk:2,topk:3,prefix:0,prefix:3,cap:16
node $B/run-rollout.mjs speed /tmp/rollout.js /tmp/speed.json --field field-jh7396nx.json \
     --policies $P --iterations 20 --rounds 3
node $B/run-rollout.mjs speed /tmp/rollout.js /tmp/speed60.json --field field-jh7396nx.json \
     --policies $P --iterations 60 --rounds 2
#    browsers: the blade positions, then one run per field board (its blade
#    part is read apart from its field ratio and is not the table's)
node $B/run-rollout-browsers.mjs /tmp/rollout.js /tmp/browsers-blade.json \
     --policies $P --positions 0,11,40,54 --iterations 200 --rounds 3
node $B/run-rollout-browsers.mjs /tmp/rollout.js /tmp/browsers-jh7396nx.json \
     --policies $P --positions 0,11,40,54 --iterations 200 --rounds 3 \
     --field field-jh7396nx.json --field-iterations 10
node $B/run-rollout-browsers.mjs /tmp/rollout.js /tmp/browsers-jh71n516.json \
     --policies $P --positions 0 --iterations 50 --rounds 3 \
     --field field-jh71n516.json --field-iterations 10
# 3. quality: every command once per slice (--slice 1/4 … 4/4, in parallel),
#    then read together
F20=topk:2=2.22,topk:3=2.09,prefix:0=3.71,prefix:3=2.02,cap:16=1.68
F60=topk:2=2.14,topk:3=1.78
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/decl-1.jsonl --policies $P --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/g94-1.jsonl --policies $P --budget 94 \
     --time-factors $F20 --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/g236-1.jsonl --policies $P --budget 236 \
     --time-factors $F20 --slice 1/4
#    topk's second equal-time counts (201 / 167 and 505 / 420 iterations)
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/h94-1.jsonl --policies base,topk:2,topk:3 \
     --budget 94 --time-factors $F60 --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/h236-1.jsonl --policies base,topk:2,topk:3 \
     --budget 236 --time-factors $F60 --slice 1/4
#    the noise control: the same three runs under another random stream
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/noise-decl-1.jsonl --policies base,reseed \
     --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/noise-94-1.jsonl --policies base,reseed \
     --budget 94 --time-factors reseed=1 --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/noise-236-1.jsonl --policies base,reseed \
     --budget 236 --time-factors reseed=1 --slice 1/4
#    K = 4, the reference: speed with topk:3 beside it (20 and 60 iterations,
#    every fixture), then quality; each field budget is run at both of its
#    factors, 1.76 and 1.55 (the declared-budget run needs none)
node $B/run-rollout.mjs speed /tmp/rollout.js /tmp/k4-speed.json --field field-jh7396nx.json \
     --policies base,topk:3,topk:4 --iterations 20 --rounds 3
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/k4-decl-1.jsonl --policies base,topk:4 --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/k4-94-1.jsonl --policies base,topk:4 \
     --budget 94 --time-factors topk:4=1.76 --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/k4-236-1.jsonl --policies base,topk:4 \
     --budget 236 --time-factors topk:4=1.55 --slice 1/4
#    the faithful random playout: speed with topk:3 and prefix:0 beside it (20
#    and 60 iterations, every fixture), then quality
node $B/run-rollout.mjs speed /tmp/rollout.js /tmp/e1-speed.json --field field-jh7396nx.json \
     --policies base,topk:3,epsilon:1,prefix:0 --iterations 20 --rounds 3
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/e1-decl-1.jsonl --policies base,epsilon:1 --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/e1-94-1.jsonl --policies base,epsilon:1 \
     --budget 94 --time-factors epsilon:1=4.13 --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/e1-236-1.jsonl --policies base,epsilon:1 \
     --budget 236 --time-factors epsilon:1=4.13 --slice 1/4
#    today's policy at topk:3's equal-time counts, B = 94 (196 and 167 iterations)
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/noise-94-196-1.jsonl --policies base,reseed \
     --budget 94 --time-factors reseed=2.09 --slice 1/4
node $B/run-rollout.mjs blade /tmp/rollout.js /tmp/noise-94-167-1.jsonl --policies base,reseed \
     --budget 94 --time-factors reseed=1.78 --slice 1/4
node $B/summarize-rollout.mjs /tmp/decl-*.jsonl
```

A field fixture holds a real game's board and its players' ids: pull it with
`field-position.mjs` from the production checkout, never into the repository.
