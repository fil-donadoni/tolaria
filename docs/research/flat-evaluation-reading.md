# A flat reading of the Evaluation, measured on the real engine (issue #11980)

> **Dated:** 2026-12-09, engine at `294126341` (base tip), bench at `1c41cf8a6`
> (`feat/issue-11980`), on the development MacBook (Apple M1 Pro, 8 cores,
> 16 GB, macOS 26.6.2) while it was also the pipeline's runner: load average
> 13–85 during the browser rounds (85 in the discarded first one), 14–28
> during the Node and Bun readings. Node 24.21.0, Bun 1.3.9, Playwright
> 1.62.1 (Chromium 151.0.7922.34, Firefox 153.0, WebKit 26.5). **Every number below is as of
> that commit, that machine and that day.** Follow-up to
> `wasm-probe-kernel.md` § 8 and § 9 question 2; the owner asked for this
> slice on 2026-12-07 and rules on adoption (§ 8).

**Question.** The WebAssembly note (issue #10471) measured on a reduced
kernel that the evaluation step runs 3.2–5.2× faster over flat integer
columns than over objects, in plain JavaScript, and named a flat reading of
`evaluate` as the one in-place lever ADR 0183 allows. The engine's Evaluation
is not the kernel's: sixteen terms and the open-position terms, several over
the hand and the mana. What does a flat reading buy the real one, per
evaluation and per whole iteration?

**The decision rule, stated in the issue before the numbers.** The note
recommends an adoption slice only if both hold; otherwise the object reading
stays and the note says by how much it missed.

1. A whole iteration on the field positions is at least **1.15×** faster
   with the flat reading, at the median, in each of the three engines.
2. The flat reading covers, with exact equality, the terms that make up at
   least **four fifths** of the Evaluation's measured time.

**Verdict up front.**

1. **The Evaluation is 24–32% of an iteration** under today's rollout policy
   (ADR 0184) on the field positions, and **28–52% of a probe**; the probes
   are 57–73% of an iteration (§ 1). A FREE Evaluation would buy at most
   1.32–1.47× per iteration. Clause 1's 1.15× asks the whole Evaluation,
   column build included, to run 1.7–2.2× faster.
2. **No term is a hotspot.** The costliest four — the mana base's two
   aggregates (manaDevelopment, colorCoverage), the Danger Clock, the
   battlefield body walk and the hand — are each at most about a third of
   it on any position, and the rest is a long tail (§ 2). Each of them is a
   cascade of the engine's own fail-closed predicates (restriction,
   replacement, cost-modifier, granted-ability, castability readers), not a
   loop over integers.
3. **The prototype covers the Danger Clock and the player rows, with exact
   equality on 1,123 evaluated states of 79 positions** (every field
   position and 72 `must` entries, every term; the field states in the three
   browsers too, and every probe of one whole search per field position and
   arm: 6,831 evaluations per arm, none differing) — **21% (3–32%) of
   the Evaluation**, against the 80% clause 2 asks (§ 3).
4. **Measured, per evaluation:** the flat arm, column build included, is
   1.21× faster than the engine in Chromium and 1.13× in WebKit at the
   median; Firefox's per-evaluation cells are noise (its copy of the engine
   reads 0.72× the engine). **Per iteration: 1.022× in Chromium, 1.010× in
   Firefox, 1.029× in WebKit** at the median over the seven positions,
   against the 1.15× clause 1 asks (§ 4).
5. **The incremental arm** reuses the parent's Danger Clock whole on 0–38%
   of probes and keeps 0–100% of the attack cells, by position; per
   iteration it is SLOWER than the engine (0.89–0.96× at the median): a
   parent build per probing ply and a reuse test per probe cost more than
   the reuse saves (§ 5).
6. **Recommendation: the object reading stays.** Clause 1 missed by a wide
   margin, 12–14 points (1.01–1.03× at the median against 1.15×); clause 2
   missed by 59 points of coverage (21% against 80%). A flat reading that
   could meet clause 2 is a rewrite of most of `evaluate.ts` and of the
   predicates it calls (§ 6, § 7).

## The bench

**Positions.** The issue asks for the bench's field positions. The four
production rows of `rollout-policy-cost.md` § 1 are not in the repository
(they hold real games, `field-position.mjs` pulls them read-only), and
pulling them again reads the whole `gameStates` table in production. The
field set here is the seven field-shaped positions the repository carries:
the six anchor boards of `wasm-probe-kernel.md` (21, 26 and 30 permanents,
two seeds each, the shape of the four production boards, lowered to real
cards and built by the engine's scenario builder) and the wide board of issue
#10755 (`positions/wide-board-issue-10755.json`, a Verdict's turn-21 board,
30 permanents). `field:0`–`field:5` are the anchors in `boards.mjs`'s order,
`field:6` the wide board. The `must` sample is every tenth entry of the tier
(72 entries; 65 of them reach a probe). Every captured state is one a probe
evaluated, inside the policy's pick: the rollout's closing leaf and the
tree's own reads are timed in § 1 but never captured.

**What is evaluated.** One search per position at 20 iterations under today's
rollout policy (the probe cut of ADR 0184 in place: three candidates per
probing ply), seeded, so every engine searches the same tree. Every
evaluation a probe makes is a candidate state; every seventh is kept, a
clone, up to 40 per position, with the position its probe started from (its
parent). Every per-evaluation reading below is made on those 40 states.

**Three seams, none in the source tree** (`bundle.mjs`, patched at bundle
time like the earlier prototypes):

- the rollout seam of issue #10134 (`selectRolloutMove` wrapped);
- an eval seam: `evaluateWithMargin` and `materialMargin` wrapped, so every
  evaluation a search makes is timed, inside a probe or outside one; the
  module's term functions left on a global;
- the Danger Clock's functions left on a global.

With no hook installed the bundle evaluates as the source does.

**The arms** (`flat-eval.mjs`, `flat-eval-terms.mjs`):

- **engine** — the engine's own `evaluate`.
- **objects** — `playerTerms` and `valueFromMargin` written out once over the
  module's own functions, term by term, so a term can be timed and swapped.
  A copy, so it is checked first: it equals the engine on every state.
- **flat** — integer columns filled from the object state once per
  evaluation: per permanent (both seats) its seat, whether it is a creature
  body (`isCreature` and not an expiring animated body), its power from the
  evaluation's layer-7 pass, whether `evaluateAttackerKeywords` lets it
  attack, infect, tapped; per player life, poison and energy. The covered
  terms read the columns; every other term is the engine's. The build is
  inside the arm's time.
- **incremental** — the flat arm, with the parent's columns kept: a row
  whose permanent kept its keyword line (the same array) and the one flag
  the attack test reads keeps its attack cell, and when every Danger Clock
  input is the parent's — rows, cells, life, poison, active player, and by
  identity every row's keyword line, type line, colours and text changes,
  which the blocker test reads — the parent's Danger Clock is reused whole.
  In the whole search the parent's reading is paid by the first probe of
  each ply (a rollout plays its plies on one state object, so it is
  forgotten at every ply); in the per-evaluation samples it is paid once,
  the parent being read before its probes.

**Equality before timing.** On every captured state the copy and each arm
are compared with the engine's `evaluateBreakdown` (both seats, all 17
terms, the margin) and `evaluate` (the value) with `Object.is`: exact, no
tolerance. Any difference refuses the reading.

**Reading.** Shares and the term profile need a fine clock, and a browser
gives a Worker a coarse one (1 ms in Firefox and WebKit): they are read in
Node (V8) and Bun (JavaScriptCore), each timer around one probe, one
evaluation or one term. Times are read in the three browsers by the bench's
method (`wasm-probe-kernel.md` § Method): each browser with the payload in a
dedicated Worker, the three open together, every round visiting each
browser, each position and each arm with the arm order rotating; the first
round discarded. Per evaluation, a sample is as many sweeps of the 40 states
as take 250 ms, calibrated once per browser, position and arm; per
iteration, one search at 10 iterations, its probes' evaluations read by the
arm (the evaluations outside probes stay the engine's). A cell is the median
of 6 measured rounds, a ratio the median of the per-round ratios, a
range is over the seven positions; medians are nearest-rank (`stats.mjs`).

## Results

### 1. The probe's share and the Evaluation's, re-read first

Median over the seven field positions, range in brackets; 20 iterations per
search.

| runtime   | probes, % of an iteration | Evaluation, % of a probe | Evaluation, % of an iteration | of it outside the probes, % of an iteration |
| --------- | ------------------------- | ------------------------ | ----------------------------- | ------------------------------------------- |
| Node (V8) | 67 (59–73)                | 38 (28–50)               | 29 (24–31)                    | 4 (2–5)                                     |
| Bun (JSC) | 65 (57–73)                | 37 (29–52)               | 28 (25–32)                    | 4 (2–6)                                     |

A probe makes one evaluation (1.00–1.03 per probe; a probe that reads at the
pass horizon makes a second), and a probing ply probes three candidates
(ADR 0184). The note of issue #10471 derived the probes at 62–73% of an
iteration from a V8 profile of the four production boards under the policy
before ADR 0184; measured here on the seven bench positions under ADR 0184,
they are 57–73%. The cut reduced the candidates per ply, not the share: what
it bought went to more probing plies per second, each still mostly probe.

**The ceiling this sets.** The Evaluation is 24–32% of an iteration, so an
Evaluation that cost nothing would buy 1 ÷ (1 − share) = **1.32–1.47×** per
iteration. To buy clause 1's 1.15× the Evaluation must shed 13% of the
iteration (1 − 1 ÷ 1.15): 41–54% of its own time, a factor of **1.7–2.2×**
on the whole Evaluation, the column build paid out of it.

### 2. The Evaluation term by term

Share of the Evaluation's time, %, object reading, median over the seven
positions and range. `body` is the battlefield walk that fills `permanents`
and `creatures` together (one loop, the two terms interleaved, as the engine
writes it); `aggregates` is `manaDevelopment` and `colorCoverage` (one call);
`census` is the mana census both seats' mana terms share; `danger` the Danger
Clock.

| term            | Node (V8)        | Bun (JSC)        | flat arm |
| --------------- | ---------------- | ---------------- | -------- |
| aggregates      | 22.8 (19.2–25.6) | 17.3 (15.7–18.9) | objects  |
| danger          | 21.0 (2.5–32.2)  | 21.1 (4.5–32.2)  | columns  |
| body            | 15.7 (14.9–23.0) | 19.3 (15.0–23.7) | objects  |
| hand            | 15.6 (13.7–20.1) | 16.5 (12.1–34.5) | objects  |
| graveyardReach  | 6.9 (5.8–9.4)    | 5.2 (4.2–11.0)   | objects  |
| census          | 4.3 (2.7–14.4)   | 4.5 (3.0–13.8)   | objects  |
| flexibility     | 2.1 (1.6–3.7)    | 2.3 (1.8–4.5)    | objects  |
| mana            | 1.4 (1.0–4.1)    | 1.4 (1.1–5.0)    | objects  |
| combatReserve   | 1.3 (0.1–1.7)    | 1.5 (0.1–1.9)    | objects  |
| declaredCombat  | 1.3 (0.3–4.3)    | 1.5 (0.5–5.8)    | objects  |
| lethalUnblocked | 0.9 (0.4–2.0)    | 1.0 (0.6–1.2)    | objects  |
| graveyard       | 0.6 (0.5–3.6)    | 0.4 (0.3–0.7)    | objects  |
| finiteManaUses  | 0.5 (0.4–0.6)    | 0.4 (0.3–0.7)    | objects  |
| landTempo       | 0.3 (0.2–0.6)    | 0.4 (0.3–0.4)    | objects  |
| inFlight        | 0.2 (0.1–0.8)    | 0.3 (0.2–1.3)    | objects  |
| loyalty         | 0.1 (0.1–0.3)    | 0.2 (0.2–0.7)    | objects  |

The order differs by position: on the six anchors the Danger Clock is 13–32%
(their boards are mostly creatures), on the wide board 3–5% (its permanents
are mostly lands and non-creatures, and its census and body walk are the
costlier). One evaluation is 411–951 µs in Node and 388–726 µs in Bun with
the term clock running (load 14–28 during that reading). The evaluation's
layer-7 pass is lazy: its walk of the board's P/T sources is charged to the first term that
reads a power or a toughness (the hand or the body walk), never to the Danger
Clock, which reads after them — so the Danger Clock's object cost is, if
anything, understated here.

**Why no term is a loop.** The kernel's evaluation was arithmetic over a
board of integers. The engine's four costliest terms are not:

- `aggregates` asks, per hand and graveyard card, whether the mana base
  covers its colours (`coversCostColors` with a cast probe) and, per
  graveyard card, by which mechanism it is castable from there;
- `body` asks of every permanent, before its body is priced, four standing
  worths (a restriction source, a replacement, a cost modifier, a land's
  non-mana abilities), each a fail-closed reader of the card's statics, and
  prices a creature through `evaluateCreature`: layer-7 P/T without
  temporary effects, `creatureValueRaw`, the restriction discount, the
  quiet-grant and inert-keyword discounts, and the card's realised script
  value;
- `hand` prices each held card by the turns its owner's mana base needs to
  cast it, through the census and the castability gates;
- `danger` is the one quadratic term the kernel also has: every eligible
  attacker against every eligible blocker, through the combat registry's
  evasion rules.

### 3. What the flat reading covers

The flat arm reads `life`, `poison`, `energy` and the Danger Clock from its
columns. The Danger Clock is the term the columns fit: its attackers are
filtered and sorted on the power column instead of a layer-7 lookup per
comparison, its blockers filtered on the body and tapped columns, its tally
read from the power and infect columns. Its blocker test stays the engine's
own `evaluateBlockerKeywords`, handed a `powerOf` that reads the column: the
evasion rules (flying, reach, menace, landwalk, protection, shadow, …) are
the combat registry's, and a bitmask copy of them would be a second rules
engine to keep in step. A position whose pending returns restore a board
reads the Danger Clock on the restored board, and there the term falls back
to the engine's path; no captured state needed it.

**Equality.** Exact on every state read:

| where                                            | positions                    | states        | differing terms      |
| ------------------------------------------------ | ---------------------------- | ------------- | -------------------- |
| Node, Bun                                        | 7 field                      | 280           | 0                    |
| Node, Bun                                        | 72 `must` (65 reach a probe) | 843           | 0                    |
| Chromium, Firefox, WebKit                        | 7 field                      | 280           | 0                    |
| Node, Bun, one whole search per position and arm | 7 field, every probe         | 6,831 per arm | 0 (value and margin) |

The Danger Clock is not zero on 216 of the 280 field states, so the check
reads it. The last row is the search `iteration` times: one search per field
position at 20 iterations, every evaluation a probe makes read by the engine
and by the arm (the search playing on the engine's value), value and margin
compared.

**Coverage, clause 2.** The covered terms are **21% (3–32%)** of the
Evaluation's time in Node and 21% (5–32%) in Bun, per position. Every other
term stays on the object path, with its share in § 2's table: the two
aggregates (16–26%), the body walk (15–24%), the hand (12–35%), graveyard
reach (4–11%), the census (3–14%), flexibility (2–5%), and a tail of small
terms, each at most 6% on any position.

### 4. Time per evaluation and per iteration, three engines

µs per evaluation, median of the measured rounds; `engine` is the engine's
own `evaluate`, `objects` the bench's copy of it.

| position | chromium engine | chromium objects | chromium flat | chromium incremental | firefox engine | firefox objects | firefox flat | firefox incremental | webkit engine | webkit objects | webkit flat | webkit incremental |
| -------- | --------------- | ---------------- | ------------- | -------------------- | -------------- | --------------- | ------------ | ------------------- | ------------- | -------------- | ----------- | ------------------ |
| field:0  | 606             | 571              | 501           | 464                  | 875            | 783             | 800          | 550                 | 298           | 288            | 252         | 257                |
| field:1  | 468             | 329              | 384           | 375                  | 525            | 775             | 400          | 725                 | 258           | 257            | 240         | 241                |
| field:2  | 624             | 508              | 533           | 503                  | 588            | 1.07 ms         | 775          | 650                 | 318           | 320            | 280         | 276                |
| field:3  | 604             | 574              | 520           | 570                  | 906            | 975             | 963          | 950                 | 334           | 333            | 296         | 293                |
| field:4  | 956             | 795              | 687           | 873                  | 750            | 1.04 ms         | 1.11 ms      | 475                 | 392           | 393            | 334         | 335                |
| field:5  | 1.00 ms         | 1.22 ms          | 616           | 696                  | 1.18 ms        | 833             | 875          | 938                 | 485           | 480            | 385         | 382                |
| field:6  | 703             | 669              | 544           | 719                  | 1.00 ms        | 1.07 ms         | 1.24 ms      | 1.35 ms             | 328           | 334            | 335         | 342                |

ms per iteration (one search at 10 iterations, its time ÷ iterations
completed):

| position | chromium engine | chromium flat | chromium incremental | firefox engine | firefox flat | firefox incremental | webkit engine | webkit flat | webkit incremental |
| -------- | --------------- | ------------- | -------------------- | -------------- | ------------ | ------------------- | ------------- | ----------- | ------------------ |
| field:0  | 135.65          | 113.43        | 115.88               | 195.70         | 160.90       | 151.60              | 64.60         | 61.70       | 66.20              |
| field:1  | 153.32          | 164.23        | 136.42               | 229.90         | 238.10       | 246.10              | 67.30         | 65.80       | 71.10              |
| field:2  | 175.83          | 158.93        | 176.47               | 259.60         | 248.20       | 200.70              | 76.00         | 72.70       | 79.70              |
| field:3  | 152.95          | 146.24        | 149.02               | 179.50         | 188.10       | 185.80              | 63.60         | 60.60       | 65.60              |
| field:4  | 201.24          | 197.70        | 214.28               | 301.20         | 271.00       | 325.50              | 89.30         | 86.90       | 90.90              |
| field:5  | 283.74          | 278.37        | 269.62               | 295.30         | 298.40       | 333.80              | 116.20        | 111.70      | 119.00             |
| field:6  | 180.15          | 192.86        | 214.62               | 247.70         | 236.30       | 296.30              | 72.90         | 72.50       | 79.00              |

Ratios, median over the seven positions and range (above 1: the second arm
is faster):

| engine   | evaluation: engine ÷ flat | evaluation: engine ÷ incremental | evaluation: engine ÷ objects copy | iteration: engine ÷ flat | iteration: engine ÷ incremental |
| -------- | ------------------------- | -------------------------------- | --------------------------------- | ------------------------ | ------------------------------- |
| chromium | 1.212 (0.894–1.411)       | 1.025 (0.899–1.179)              | 0.829 (0.754–1.029)               | 1.022 (0.978–1.099)      | 0.959 (0.906–1.031)             |
| firefox  | 0.822 (0.396–1.313)       | 0.810 (0.553–1.202)              | 0.716 (0.363–1.106)               | 1.010 (0.827–1.077)      | 0.889 (0.840–0.951)             |
| webkit   | 1.133 (0.995–1.243)       | 1.130 (0.964–1.233)              | 0.993 (0.980–1.001)               | 1.029 (0.996–1.045)      | 0.954 (0.898–0.981)             |

**Read the iteration column**: it is the decision figure, and it is
1.01–1.03× at the median in the three engines, inside the rounds' spread
(per-position ranges 0.83–1.10). Per evaluation, WebKit reads cleanly — its
copy of the engine is within 2% of the engine (0.98–1.00) — and the flat arm
is 1.13× (1.00–1.24) faster there, column build included; Chromium reads
1.21× (0.89–1.41). Firefox's per-evaluation cells are not readable: its copy
of the engine, the same code, reads 0.72× (0.36–1.11) the engine, a spread no
code difference explains; the machine's load ran 13–39 over the measured
rounds. The arithmetic agrees with what is readable: the Danger Clock is 21%
of an evaluation at the median, so a flat reading that made it free would
make an evaluation 1.27× faster; the measured 1.13–1.21× is that less the
column build and the blocker tests the columns keep. At 24–32% of an
iteration, 1.2× on the Evaluation is **1.04–1.06× on the iteration**, as a
ceiling — and the measured 1.01–1.03× sits under it.

### 5. The incremental arm

A probe evaluates the position one candidate move from its parent. Over the
40 states of each position (Node; the counters are the same in every
engine, the arithmetic is deterministic):

| position | probes read | Danger Clock reused whole | attack cells kept  | non-zero Danger Clock |
| -------- | ----------- | ------------------------- | ------------------ | --------------------- |
| field:0  | 40          | 12 (30 %)                 | 339 of 340 (100 %) | 27                    |
| field:1  | 40          | 15 (38 %)                 | 248 of 251 (99 %)  | 19                    |
| field:2  | 40          | 4 (10 %)                  | 72 of 361 (20 %)   | 32                    |
| field:3  | 40          | 15 (38 %)                 | 359 of 361 (99 %)  | 38                    |
| field:4  | 40          | 0 (0 %)                   | 18 of 451 (4 %)    | 38                    |
| field:5  | 40          | 13 (33 %)                 | 452 of 452 (100 %) | 30                    |
| field:6  | 40          | 0 (0 %)                   | 0 of 247 (0 %)     | 32                    |

- **The Danger Clock is untouched by 30–38% of probes on four anchors and
  0–10% on the other three**: a land, a non-creature spell, a pass leaves
  every input as the parent had it, and the parent's value is reused whole.
  The reuse test also asks every row's blocker-test inputs (keyword line,
  type line, colours, text changes) to be the parent's very arrays, and on
  a board where a static grants keywords they rarely are (next point).
- **The attack cells survive on four anchors (99–100% kept) and are
  rebuilt on the other three** (0–20% kept on `field:2`, `field:4`,
  `field:6`; the first two are the anchors with a keyword-granting lord,
  Elvish Champion): every settle pass writes the granted keywords back onto
  each instance as a fresh array (`syncLayer6`), so where a static grants a
  keyword the line a row was built from is a different array in the probe
  even when its contents are the same. Comparing contents instead of identity would cost
  the walk the cell saves.
- **Power is recomputed whole in every probe**: layer 7 reads the whole
  board, so a row's power is the parent's only if no source of P/T moved,
  which is the question the layer-7 pass answers by walking them.
- The parent's columns are at hand in the bench because the parent is read
  first. In the search the parent of a probing ply is the state the ply
  plays from, which the policy does not evaluate before probing: the arm
  pays one parent build per ply, charged to its first probe, and the
  iteration figure includes it.

**Time.** Per evaluation the incremental arm reads 1.03× the engine in
Chromium, 1.13× in WebKit and 0.81× in Firefox (the same noise as its flat
cell), against the flat arm's 1.21×, 1.13× and 0.82×: the reuse buys nothing
per evaluation. Per iteration it is 0.96×, 0.89× and 0.95× the engine —
slower — because a probing ply pays one more column build and Danger Clock
(its parent's) for three probes, every probe pays the reuse test, and the
reuse fires on a third of the probes at best and on none where a static
rewrites the keyword lines.

The incremental arm is a reading; it is outside the decision rule.

### 6. The rule, clause by clause

1. **A whole iteration at least 1.15× faster with the flat reading, at the
   median, in each engine.** Missed in every engine: the flat iteration
   runs 1.022× (0.978–1.099) the engine's speed in Chromium, 1.010× (0.827–1.077) in Firefox and 1.029×
   (0.996–1.045) in WebKit, at the median over the seven positions — 12–14
   points short of 1.15×. § 4's arithmetic caps a reading that covers a fifth
   of the Evaluation near 1.06×, so more rounds on a quieter machine would not
   turn it.
2. **The flat reading covers, with exact equality, terms making up at least
   four fifths of the Evaluation's time.** Missed: the covered terms are
   21% (3–32%) of it in V8 and 21% (5–32%) in JavaScriptCore, 59 points
   short at the median, and short on every position. Equality is exact on
   every term it covers.

**Recommendation: no adoption slice; the object reading stays.** Both
clauses miss, and § 1 bounds what any flat reading of the Evaluation alone
can buy: 1.32–1.47× per iteration if it cost nothing. To clear clause 1 a
flat Evaluation needs 1.7–2.2× on the whole of it, which means the body walk,
the hand and the aggregates (together half of it) running several times
faster, exact to the bit — and each of them is the engine's readers of the
card's statics and scripts, not a loop over a board.

## 7. What adoption would touch

Counts at `294126341`, tests excluded.

- **The terms that move with the prototype's columns**: 4 of 22 (the 17
  per-seat `EvalTerms` and the five open-position terms of
  `valueFromMargin`): `life`, `poison`, `energy` (whose object reading is
  already a field read) and the Danger Clock. **18 stay**, among them three
  of the four costliest.
- **The Danger Clock's code**: `dangerClock` (3 call sites, 2 files) and
  `predictUnblockedThreat` (3 call sites, 1 file) would read columns; the
  blocker test `evaluateBlockerKeywords` (3 call sites, 3 files) and the
  attack test `evaluateAttackerKeywords` (5 call sites, 5 files) would stay
  the combat registry's.
- **Where the columns would be built**: once per evaluation, beside the
  layer-7 pass `evaluateWithMargin` opens (`beginLayer7Pass`, 11 calls in
  `evaluate.ts`), so on the three entries that open one —
  `evaluateWithMargin` (which `evaluate` calls), `materialMargin`,
  `evaluateBreakdown` — and invalidated with the evaluation: nothing outlives
  it, so nothing has to be invalidated. `evaluate.ts` itself is 4,228 lines,
  80 functions, 56 import lines from 54 modules (27 under `ai/`).
- **A flat reading of the rest** would put the same columns under
  `getEffectivePT` (58 call sites in 21 files) and the keyword reads
  (`staticAbilities.includes`, 78 sites under `convex/gre/`), and rewrite the
  fail-closed readers the body walk and the hand call — the engine's data
  model again, which § 8 of the WebAssembly note already counted.
- **An incremental update across a probe** is within reach for the Danger
  Clock (§ 5: a reuse test over the columns, a parent build per ply) and
  measured not to pay (0.89–0.96× per iteration); it is not within reach for
  power: a row's power is the parent's only when no P/T source
  moved, and only the layer-7 walk knows. For the body walk, the hand and
  the aggregates it would need each reader to declare what it read.

## 8. For the owner

By the rule, **no adoption slice**: the object reading stays. Questions:

1. **Close the flat-evaluation question as measured**, with this note as its
   record? Recommended: yes. The lever left inside the Evaluation is not its
   data layout but its cost structure — the fail-closed readers each term
   pays per permanent — and that is a profile-guided, term-by-term
   optimisation of the engine (exact by construction, no second copy), a
   different question from this one.
2. **The WebAssembly note's § 9, questions 1 and 3**, never ruled (it closed
   with its PR, § 9 still reading "Pending"): close the WebAssembly question
   as measured, ADR 0183 unchanged, with a pointer from its "Engine rewrite"
   section to that note? And nothing more for that bench to read (a Rust or
   AssemblyScript arm, release Chrome and Safari, a phone)? Recommended: yes
   to both; this note adds that on the real engine the Evaluation is under a
   third of an iteration, so even a free one buys under 1.5×.

## Not measured

- **The four production field boards.** Not in the repository, and a fresh
  pull reads the whole production `gameStates` table. The seven positions
  here are field-SHAPED (the anchors match those boards' permanents, hands
  and libraries; the wide board is a real Verdict's), not field-played.
- **A flat reading of the body walk, the hand, the aggregates.** Not
  attempted: each is a cascade of the engine's readers of statics and
  scripts, and a column copy of them is the second engine this project has
  ruled out (ADR 0000, ADR 0183).
- **The shares in a browser.** A Worker's clock is too coarse to time one
  evaluation (1 ms in Firefox and WebKit); the shares are V8's and
  JavaScriptCore's in Node and Bun, Gecko has none.
- **Devices.** One Apple-silicon laptop, under load. No phone, no x86.
- **The field.** Every sample repeats the same 40 states, the best case for
  every arm's compiler and cache.

## Reproduce

```bash
B=docs/research/scripts/brain-bench
node $B/run-flat-eval.mjs build /tmp/flat.js
# shares, term profile, equality (field + must sample), incremental counters
node $B/run-flat-eval.mjs local /tmp/flat.js /tmp/local-node.json
bun  $B/run-flat-eval.mjs local /tmp/flat.js /tmp/local-bun.json
# the arms in Chromium, Firefox and WebKit
node $B/run-flat-eval.mjs browsers /tmp/flat.js /tmp/browsers.json --rounds 6 --sample-ms 250 --iterations 10
# the tables above
node $B/summarize-flat-eval.mjs /tmp/local-node.json /tmp/local-bun.json /tmp/browsers.json
```
