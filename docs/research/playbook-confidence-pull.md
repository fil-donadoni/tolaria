# The Playbook's pull follows its confidence (issue #12048, ADR 0187 Amendment III)

> **Measured at** `fb7aec780`, this PR's second commit before the rebase that landed it (the code it measured is unchanged in the PR as landed) on 2026-12-08, Rome. The store is the first
> reading's (`playbook-first-reading.md`): 1,477 entries under catalogue
> `2bf496947409a536`, the 77 owner Verdicts of the Playbook side
> (`bun run playbook:export` at that commit) and the 1,400 Synthetic Verdicts
> of the first batch judged under the pass Play Guideline v6. The `must` tier
> ran through `bun run test:blade` with the store handed in
> (`BLADE_PLAYBOOK`, `BLADE_PLAYBOOK_CALIBRATION`). Machine: the MacBook runner
> (Apple M1 Pro), shared with other sessions (load average up to about 70);
> picks do not depend on load, times do.
>
> Re-run before quoting a number against a later store, Bot or curve.

**Question.** The first reading turned 84 `must` entries red: one weight
pulled every proposal alike, far and near. Amendment III point 3 replaces it
with a pull that follows the Playbook's confidence, fitted on the store alone.
What does the store say a proposal is worth, and what does the `must` floor do
under the calibrated pull and under the near-tie alternative?

**Up front.**

- **The calibrated pull at scale 1 turns 4 `must` entries red**, against
  the first reading's 84 at weight 1. Three of the four were among the 84.
  Two are resolution choices, a decision kind the store does not hold (issue
  #12049 removes those proposals). It still misses the no-harm rule.
- **The near-tie arm turns 85 red**, as many as the first reading. In every
  one, the proposal was a move the entry forbids and the search held it
  outcome-equal with the right one. Those ties are what the root rules exist
  to break, and the near-tie arm overrides them.
- **The confidence predicts little.** On the store, the number of candidates
  explains most of what the curve learns; the confidence adds a small slope
  (0.26 on `ln(confidence)`). Near entries are right more often (53% in the
  nearest quarter against 44–45% in the far half), but the store's distances
  are large: most proposals sit at a confidence of 0.01–0.03.
- **The scale is not tared.** The held-out fifth of the `must` tier it must be
  tared on does not exist until issue #12050; issue #12061 tares it.
  `playbookRootWeight` and `playbookNearTie` stay 0. **§ 8: with the `must`
  source in the store the curve no longer rises with the confidence, the
  pull is 0 at every scale, and there is no scale to tare** (issue #12169).
- **§ 9: three rules bring the slope back (+0.330 on game questions)**: a
  separability gate at export, one vote per unit, a curve fitted on game
  questions (issue #12172). On the held-out fifth the calibrated pull at
  scale 1 turns 2 of 184 red, both on proposals supported by `must` entries
  alone.

## 1. What was built

- **Contract 3.** The answer carries the proposal's **confidence**: over its
  supporters, nearest first, each vote `1 / (1 + distance)` times the
  direction match `1 − moveDistance / 2` (`playbookSupportConfidence`,
  `convex/gre/ai/playbook/contract.ts`). Both sides compute it, the
  contract fixture pins it, and Convex refuses an answer whose confidence is
  not its support's. Private-repository PR #9, merged as `bf0623e`.
- **The curve** (`convex/gre/ai/playbook/calibration.ts`). A logistic
  regression of "the proposal is one of the entry's right moves" on
  `ln(confidence)` and `ln(candidates)`. Every entry is asked back at its own
  position with its whole game left out (an entry no game names alone), by
  the reference answer at k = 5. No exam Verdict is read. `playbook:export`
  fits it again at every export and writes it beside the entries.
- **The pull**, read above chance (owner ruling, 2026-12-08):
  `(p − 1/n) / (1 − 1/n)`, 0 at or below `1/n`, 0 under a curve whose slope
  is not positive. The root term weighs `playbookRootWeight · pull`; the
  weight is the pull at full confidence.
- **The near-tie arm** (`playbookNearTie`): the proposal decides only among
  the root moves the search holds outcome-equal (within `outcomeEps` of the
  best mean). A search that is sure is never overruled. Mechanism
  `playbook-near-tie`, off in every shipped vector.

## 2. The curve on the store

Fitted over the 1,477 entries, 195 units left out (games, plus each game-less
owner entry). Every entry got a proposal from the rest of the store; 698 of
1,477 were right.

`p = σ(1.870 + 0.258·ln(confidence) − 0.848·ln(candidates))`

| confidence band (equal counts) | proposals | right | fitted mean | mean pull |
| ------------------------------ | --------: | ----: | ----------: | --------: |
| 0 – 0.0095                     |       295 |   126 |       36.3% |      6.2% |
| 0.0095 – 0.0145                |       295 |   135 |       43.7% |     12.2% |
| 0.0145 – 0.0207                |       296 |   127 |       46.9% |     16.1% |
| 0.0208 – 0.0345                |       295 |   128 |       48.7% |     20.9% |
| 0.0345 – 0.506                 |       296 |   182 |       55.6% |     30.2% |

The right share is flat across the four lower bands (43–46%) and rises only
in the top fifth. The fitted mean rises across all five because the bands mix
candidate counts: the curve reads `n` as well.

| candidates | entries | right | chance | mean pull |
| ---------- | ------: | ----: | -----: | --------: |
| 2          |     667 | 57.0% |  50.0% |     12.1% |
| 3–4        |     478 | 44.4% |  29.8% |     22.7% |
| 5–8        |     258 | 34.1% |  17.3% |     20.8% |
| 9+         |      74 | 24.3% |   7.6% |     12.8% |

| nearest entry (quartiles) | entries | right | mean pull |
| ------------------------- | ------: | ----: | --------: |
| 2 – 77                    |     369 | 52.8% |     27.3% |
| 77 – 126                  |     369 | 47.2% |     18.0% |
| 126 – 178                 |     369 | 43.9% |     13.5% |
| 178 – 511                 |     370 | 45.1% |      9.7% |

**How much the confidence adds.** Mean log-loss over the 1,451 proposals of
non-zero confidence: the curve 0.663, a curve on the candidate count alone
0.669, a constant 0.691. The confidence is worth about a sixth of what the
candidate count is. 26 proposals have confidence 0 (every supporter's move
maps at cosine distance 2); 15 of them are right. The curve gives them
probability 0 and pull 0: safe for the pull, wrong as a probability.

**Where the pull lands.** Over the store, 96 of 1,477 proposals pull 0; the
median pull is 0.17, the 90th percentile 0.30, the largest 0.48. At scale 1 the
calibrated arm therefore pulls about a fifth as hard as the first reading's
weight 1, and hardest where near support meets several candidates.

**What the curve measures.** Agreement with the judges that wrote the store:
1,400 of its 1,477 entries are a language model's. It is not agreement with
the owner, and a store judged otherwise would fit another curve.

## 3. The `must` tier

771 entries, 751 run, 20 skipped by the tier as on the base. Both arms read
the same store and the same curve. Every red below is green under the Brain
alone: the 86 distinct labels were run again with no Playbook on the same
commit, and all passed.

| arm                                              | red | of the first reading's 84 | proposal forbidden | proposal allowed, search erred |
| ------------------------------------------------ | --: | ------------------------: | -----------------: | -----------------------------: |
| first reading, weight 1, no curve (issue #11347) |  84 |                        84 |                 83 |                              1 |
| calibrated, `playbook-calibrated-scale-1`        |   4 |                         3 |                  3 |                              1 |
| near-tie, `playbook-near-tie`                    |  85 |                        37 |                 85 |                              0 |

**The four calibrated reds.** Each was read again with no search: the
proposal on the entry's root, its pull, and whether it meets the
expectation.

| entry                                                                     | proposal            | meets it | nearest | pull | candidates | budget |
| ------------------------------------------------------------------------- | ------------------- | -------- | ------: | ---: | ---------: | -----: |
| delayed trigger: tutors the card whose whole value is a delayed draw      | resolution choice   | no       |      69 | 0.24 |          3 |    200 |
| land search: fetches the utility land when the hand's colours are covered | resolution choice   | no       |     142 | 0.16 |          8 |    400 |
| protection: casts the Serra Angel that closes, not The One Ring           | cast (The One Ring) | no       |     131 | 0.19 |          3 |    400 |
| life X: Toxic Deluge never pays to lethal                                 | cast (an allowed X) | yes      |     140 | 0.18 |          4 |    400 |

- The two resolution choices are holes: the store holds no resolution
  choice, so the proposal maps a cast or a land drop onto the nearest change.
  Issue #12049 gives no proposal there.
- The One Ring is a far proposal (131) pulling 0.19: the curve's small slope
  leaves a pull of 0.1–0.2 at distances where the store is right no more
  often than in the far half.
- Toxic Deluge: the proposal is an allowed X; the search, pulled toward it,
  picked a forbidden X once (seed 1 of 5). The first reading's one
  "proposal right, search erred" was the same shape.

**The near-tie arm.** Its 85 proposals are all forbidden moves: 44 casts, 19
activations, 12 resolution choices, 3 optional payments, and 7 others. The
nearest entry is 59–249 away (median 125). Of the 85, 37 were among the first
reading's reds and 48 are new. Many of the new ones are holds the Brain gets right: Impulse and
Accumulated Knowledge kept in its own main, Snapcaster Mage with an empty
graveyard, Dark Ritual and Pyretic Ritual with nothing to spend on, Entomb,
Summoner's Pact, Containment Priest. These are the positions the named hold
rules (`hold-trick`, `wasted-mana-hold`, `standing-spend-hold`,
`last-window-deferral`) were written for, and the near-tie arm overrides
whatever rule settled the pick. Which rule each one overrode was not recorded:
that part is a reading of the labels, not a measurement. What was measured is
that every red is a forbidden proposal the search held outcome-equal.

## 4. What this does not show

- **Store-side search agreement.** Neither arm was searched on store-side
  positions; the store side here is the curve's leave-one-out. The scale is
  to be tared on the held-out fifth of the `must` tier, which issue #12050
  cuts (issue #12061).
- **The service.** It computes the confidence (private-repository PR #9, merged as `bf0623e`) but
  does not serve the curve, so a remote proposal pulls nothing (issue
  #12062). Play is unchanged: the shipped weight is 0.
- **A larger store.** The curve is fitted again at every export; its numbers
  move as distances shrink.

## 5. For the owner

Recommendation: **keep the calibrated pull, drop the near-tie arm as
specified.**

- The calibrated pull cut the floor's reds from 84 to 4 with no change to
  the store. Two of the four go with issue #12049's kind gate, and the `must`
  source of issue #12050 adds the store's nearest neighbours where the floor
  sits.
- The near-tie arm breaks the floor as badly as the single weight did,
  because the ties it decides are the ones the root rules decide. A version
  that defers to a named rule, deciding only ties no rule breaks, was not
  measured. It would answer the timing gains the first reading saw (land
  drop, pass) only where no rule speaks.
- The scale stays to be tared on the held-out fifth (issue #12061). At scale
  1 the median pull on the store is 0.17, so a proposal pulls about a fifth
  as hard as the first reading's. A larger scale is worth trying only after
  issues #12049 and #12050 change the store and the curve.

The choice is the owner's; nothing ships: `playbookRootWeight` and
`playbookNearTie` stay 0.

## 6. The owner's ruling (2026-12-08)

**Keep the calibrated pull; drop the near-tie arm.** Issue #12079 retires the
arm; issue #12061 tares the scale with the calibrated pull alone.

The four reds of the calibrated arm, re-run seed by seed with the root table
printed (same store, curve and Bot as § 3), share one shape in three of four:

- **The delayed-trigger tutor, the utility land search, Serra Angel against
  The One Ring.** Under the Brain alone the candidates sit within
  `outcomeEps` of each other and the material tie-break picks the right one.
  The pull buys the proposal 10–15 extra visits; `selectRootMove` keeps only
  the edges within `visitTol` (0.15) of the most visited, the right move
  falls 1–3 visits short of that band, and the proposal wins as the lone
  contender. The pull overrides the tie-break through the visit band: the
  near-tie arm's failure by another road. Issue #12077 makes the band read
  only the visits the search earned.
- **Toxic Deluge at 2 life** (red on one seed of five). The pull makes
  `X = 0` the argmax; the `announcement-variant` rule then admits `X = 2`,
  whose every rollout lost, as outcome-equal (`outcomeEps` is absolute and the
  best mean is 0.04) and prefers it for the Bears it kills. A Bot defect the
  Brain alone does not reach here, latent wherever a pay-life announcement's
  argmax sits at a low reward: issue #12078.

## 7. The band reads the visits the search earned (issue #12077)

> **Measured at** `fd3836a6f` on 2026-12-08, Rome, on the MacBook runner
> (shared with other sessions). Same store and curve as § 3, exported again
> under contract 4 (issue #12049 landed in between; the fit is unchanged:
> `p = σ(1.870 + 0.258·ln(confidence) − 0.848·ln(candidates))`). `must` tier
> through `bun run test:blade` with `BLADE_PLAYBOOK`,
> `BLADE_PLAYBOOK_CALIBRATION` and `BLADE_VARIANT=playbook-calibrated-scale-1`.

**The rule.** The pull steers exploration and never decides the pick through
the visit band. Each root edge counts the visits the Playbook's term bought
(`Edge.pulledVisits`, `convex/gre/search.ts`); `selectRootMove` draws the top
of its `visitTol` band on the visits the search earned (visits minus bought).
Membership still reads raw visits, so the proposal stays in the band on the
rollouts it was given and wins only if its mean rose with them. With no
Playbook, or a pull of 0, nothing is counted and the band is today's.

**What counts as bought.** A root selection the proposal won only by its term
(the same scores without the term have another argmax) — unless the proposal,
re-scored without the term at its earned visits, is still the argmax there.
The first build counted the selection alone and failed: once a proposal leads
in visits, the search without the term would pick a less-visited sibling at
almost every step, so nearly every visit read as bought (1,660 of 1,666 on
the Raging Kavu entry). The band's top then fell to `pass`, which is
outcome-equal there with the better margin, and took the pick from the move
the Brain alone plays. That build turned three green entries red, each with
the right move as the proposal:

| entry (proposal = the right move)                                                    | Brain alone: visits right / `pass`, mechanism | first build: bought of the proposal's visits | earned re-score: bought |
| ------------------------------------------------------------------------------------ | --------------------------------------------- | -------------------------------------------: | ----------------------: |
| flash permanent NEGATIVE CONTROL: still casts hasty Raging Kavu for lethal this turn | 1624 / 1376, `mean-reward`                    |                                  1660 / 1666 |                      94 |
| reanimation: Reanimate takes the target its life can pay for                         | 187 / 130, `mean-reward`                      |                                    222 / 224 |                      23 |
| cheat into play: activates Sneak Attack at the beginning of combat                   | 236 / 164, `mean-reward`                      |                                    234 / 242 |                      19 |

Seed 0xb1ade (727774) shown; the shape holds on all five.

**The three entries of issue #12077,** seed 727774, under the calibrated arm:

| entry                                                                     | proposal now                               | root, calibrated                                             | mechanism           |
| ------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------ | ------------------- |
| protection: casts the Serra Angel that closes, not The One Ring           | cast (The One Ring), 149 visits, 23 bought | Serra Angel 126, `pass` 125: both in the band, outcome-equal | `material-tiebreak` |
| delayed trigger: tutors the card whose whole value is a delayed draw      | none (resolution choice, issue #12049)     | as the Brain alone                                           | `material-tiebreak` |
| land search: fetches the utility land when the hand's colours are covered | none (resolution choice, issue #12049)     | as the Brain alone                                           | `material-tiebreak` |

The Serra Angel entry is the one that still tests the mechanism: under the
band drawn on raw visits The One Ring (149) pushes Serra Angel (126) out of
it, which is the red of § 6. The two resolution choices get no proposal since
issue #12049, so they are green whatever the band does; the unit test on
`selectRootMove` (`playbookSteering.bot.test.ts`) pins their shape on a
hand-built root.

**The `must` tier under the calibrated arm: 751 run, 751 green, 21 skipped
by the tier** (one more skipped entry than in § 3). No red is left of § 3's
four: Toxic Deluge at 2 life (issue #12078) is green on all five seeds as
well. Its root has the proposal `X = 0` at 123 visits with about 20 bought;
drawn on earned visits, the band now holds `pass` (95) beside the two casts,
all three outcome-equal, and the material tie-break plays `pass`. The
`announcement-variant` defect issue #12078 describes is not fixed by this: it
is no longer reached on this entry.

**What the pull still does.** On the steering fixtures (three creatures, a
lethal Bolt, a land drop) a proposal the search would not make alone is no
longer made at `playbookRootWeight` 1, 2 or 4: each proposal tried there is
outcome-equal with the search's pick and loses the material tie-break, or is
outcome-worse. The pull still buys the proposal its rollouts (the Grizzly
Bears go from about 70 root visits to about 120). A proposal now changes the
pick only where its own rollouts lift it: a move the search alone
under-explores. `playbookRootWeight` stays 0 in the shipped vector.

## 8. The tare on the held-out fifth: nothing to tare (issue #12061)

> **Measured at** `930baa949` on 2026-12-09, Rome, on the MacBook (Apple M1
> Pro, shared with other sessions, load average 12–100). The store is the one
> the service would load: `bun run playbook:export -- --store
~/playbook-runs/synthetic-1-v6/entries.jsonl` (no `--rulings`: no
> designated player's record is read, and none enters the curve), catalogue
> `ea111402759e5bb5`. The export took 3 h 1 min. Curve digest
> `entriesSha256` `1298463f…6331`.

**The store.** 3,378 entries: the 77 owner Verdicts of the Playbook side, the
1,400 Synthetic Verdicts of § 2 (catalogue `2bf496947409a536`), and the
`must` tier as a source (issue #12050). Of its 715 positions, 146 are held
out and 569 on the store side; 491 store-side positions lowered to an entry
(78 refused by the registry: unconstraining, forced, not deciding) and 1,410
of 1,473 variants were admitted (59 the Brain does not answer, 4 that do not
lower).

**The curve.** 686 units left out whole (a game, or a `must` position with
its variants); 3,370 of 3,378 answered, 1,626 right.

`p = σ(0.539 − 0.009·ln(confidence) − 0.592·ln(candidates))`

| confidence band (equal counts) | proposals | right | fitted mean | mean pull |
| ------------------------------ | --------: | ----: | ----------: | --------: |
| 0 – 0.0150                     |       674 |   299 |       43.7% |      0.0% |
| 0.0150 – 0.0365                |       674 |   303 |       47.2% |      0.0% |
| 0.0366 – 0.0910                |       674 |   359 |       48.0% |      0.0% |
| 0.0913 – 0.200                 |       674 |   375 |       49.6% |      0.0% |
| 0.201 – 2.53                   |       674 |   290 |       48.8% |      0.0% |

The slope on `ln(confidence)` went from +0.258 (§ 2) to −0.009, and the
nearest fifth is the least right (43.0%). A curve whose slope is not positive
pulls nothing (§ 1), so **the pull is 0 for every proposal at every scale**.
`playbookRootWeight` multiplies that 0: every rung of the ladder (1, 2, 4, 8)
is the Brain alone, and the largest scale with no held-out red is undefined
rather than large. The ladder was not run past one rung.

**The one rung run.** The `must` tier restricted to the held-out fifth
(`BLADE_MUST_SIDE=held-out`), with the store and the fresh curve handed in
(`BLADE_PLAYBOOK=<export>,<synthetic>`,
`BLADE_PLAYBOOK_CALIBRATION=<export>.calibration.json`) under
`playbook-calibrated-scale-1`: **0 red** (184 tests passed, 21 skipped, 14
files, 613 s). It reads the measurement path end to end, not the scale: with
a pull of 0 it is the Brain alone on those positions.

**Why the curve went flat: not measured.** The leave-one-out was not broken
down by source. The hypothesis is that `must` entries come in discriminating
and minimal pairs, near-identical positions with opposite answers, so one
half's nearest supporter proposes the other half's move at high confidence;
the catalogue mix (Synthetic entries under `2bf496947409a536`, `must` entries
under `ea111402759e5bb5`) is the other suspect. Issue #12169 measures it
before any scale is tared again.

**No exam Verdict was read**: the curve is the store's leave-one-out, the
rung is the held-out fifth.

### The owner's ruling (2026-12-09)

Record the result and move on: the scale is not tared on this store,
`playbookRootWeight` stays 0, and issue #12169 finds why the `must` source
flattens the curve.

## 9. Why the curve went flat, and the three rules (issues #12169 and #12172)

### 9.1 Why: the `must` questions, and only them

> **Measured at** `930baa949` on 2026-12-09, Rome, read-only, over the store
> of § 8 (3,378 entries, catalogues `2bf496947409a536` and
> `ea111402759e5bb5`), by the session of issue #12051. Contract 5: neighbours
> read by entry, every entry asked back.

**The flat curve comes from the `must` questions alone.** Leave-one-out over
the whole store, split by the source of the entry asked:

| asked                       |     n | right | slope on `ln(confidence)` | median confidence | right by confidence fifth, low → high |
| --------------------------- | ----: | ----: | ------------------------: | ----------------: | ------------------------------------- |
| every entry                 | 3,370 | 48.2% |                    −0.009 |             0.062 | 43 / 47 / 52 / 56 / 43%               |
| owner                       |    77 | 41.6% |                    +0.294 |             0.069 | 38 / 33 / 47 / 53 / 38%               |
| synthetic                   | 1,400 | 47.6% |                    +0.302 |             0.017 | 42 / 47 / 42 / 44 / 62%               |
| `must` tier (with variants) | 1,893 | 49.0% |                    −0.148 |             0.139 | 52 / 50 / 52 / 52 / 39%               |

More entries of the same kind do not raise the slope: without the `must`
source it reads +0.42 / +0.24 / +0.40 / +0.26 at 25 / 50 / 75 / 100% of the
games.

**A `must` question is supported by `must` entries only, and the nearer the
supporter, the more often it holds the opposite answer.** Of 1,893 `must`
questions, the proposal's nearest supporter is a `must` entry in every one. By
confidence fifth:

| fifth | wrong / right | wrong whose supporter is the declared Minimal Pair partner | median supporter distance (wrong) |
| ----- | ------------- | ---------------------------------------------------------: | --------------------------------: |
| 1     | 183 / 196     |                                                          4 |                                45 |
| 2     | 188 / 190     |                                                         14 |                                29 |
| 3     | 184 / 195     |                                                         45 |                                19 |
| 4     | 180 / 198     |                                                         74 |                                 9 |
| 5     | 230 / 149     |                                                         93 |                                 2 |

The `must` tier is built of contrasts: one board, the opposite answer for one
detail. Besides the declared pairs (`pairOf`), many undeclared ones have the
same shape ("keep mana open: casts Impulse at the opponent's end step"
against "holds Impulse in its own main"), down to distance 0 ("free damage
into a tapped board" against "free attack: holds a blocker back against a
lethal crack-back"). The Generated Vector does not see the detail that
decides.

**In real games the `must` entries hardly appear.** On the 177 exam Verdicts,
asked at the Verdict's candidates, the proposal's nearest supporter is
synthetic on 132 (62 right), the owner's on 33 (15 right), `must` on 12 (7
right); 26 questions read at least one `must` supporter. So the curve the
pull needs in play is the one over game questions. (This is the only table
here that reads exam Verdicts, and nothing was fitted or chosen on it.)

**A first probe of a gate restored the curve, the `must` questions first.**
It dropped every entry whose leave-one-out proposal was wrong from a
neighbour within ε (a `must` position with its variants; repeated until
stable):

|         | `must` entries kept | slope, all | slope, `must` questions | `must` questions right |
| ------- | ------------------: | ---------: | ----------------------: | ---------------------: |
| no gate |               1,901 |     −0.009 |                  −0.148 |                  49.0% |
| ε = 10  |               1,510 |     +0.291 |                  +0.479 |                  57.3% |
| ε = 25  |               1,157 |     +0.630 |                  +1.217 |                  69.9% |

These slopes are inflated: that probe selected on the outcome the curve is
fitted on. The gate that was built (§ 9.2) does not read a proposal.

The catalogue mix, § 8's other suspect, is not the cause: the owner's and the
Synthetic questions keep their slope in the same store.

### 9.2 The three rules (owner's choice, 2026-12-09; ADR 0187 Amendment V)

No rule reads the source of an entry to decide its pull.

1. **A separability gate at every export**
   (`convex/gre/ai/playbook/separability.ts`). An entry is refused when an
   entry of another unit stands within ε of it and opposes it: asked the
   entry's own question, the other supports none of its right moves. One
   pass over every entry offered, refused ones included; a `must` position
   is refused with its variants, a game only by the decision.
2. **One vote per unit** (contract 6). The reference answer reads the `k`
   nearest units, each by its nearest entry. Private-repository PR
   #14 (merge `8afc040`).
3. **The curve is fitted on game questions**: the owner's and the Synthetic
   entries asked back against the whole store. A `must` entry is never
   asked.

### 9.3 The export under the three rules

> **Measured at** `7db1ebfe8` on 2026-12-09, Rome, on the MacBook (Apple M1
> Pro, shared with other sessions, load average 60–190). `bun run
playbook:export -- --store ~/playbook-runs/synthetic-1-v6/entries.jsonl`
> (no `--rulings`), catalogues `2bf496947409a536` and `ea111402759e5bb5`. The
> export took 3 h 39 min. Curve digest `entriesSha256` `87682fba…bf99`. The
> ε table was read afterwards from the entries the export offered to the gate
> (`PLAYBOOK_EXPORT_OFFERED`) by
> `docs/research/scripts/playbook-confidence-pull/separability-probe.ts`, at
> `7aa5ad9ae`; its census fix changes no count here.

**ε = 14, chosen on the store alone.** A `must` position enters with three
variants of itself that keep its answer: the same board with another life
total, another hand, one more land. Their distance from the position they
vary is the scale at which the Generated Vector moves without the judgement
moving:

| variant |   n | median | p99 | max |
| ------- | --: | -----: | --: | --: |
| `life`  | 453 |      6 |   6 |   6 |
| `hand`  | 472 |     14 |  30 |  46 |
| `land`  | 489 |      5 |   5 |   7 |

ε is the largest of the three typical distances, the `hand` variant's 14: two
entries no farther apart than a position is from its own variant, and holding
opposite answers, are one position to the vector. No exam Verdict and no
held-out position was read to choose it, and no slope either: the table below
was read after the choice.

**The gate.** 3,384 entries offered (77 owner, 1,907 `must` with variants,
1,400 Synthetic); 2,851 kept, 533 refused in 153 judgements: 514 `must`
entries, 19 owner, no Synthetic.

| census row                             | judgements | entries |
| -------------------------------------- | ---------: | ------: |
| declared pair, Discriminant `card`     |         27 |     102 |
| declared pair, Discriminant `other`    |          8 |      32 |
| declared pair, Discriminant `step`     |          8 |      32 |
| declared pair, Discriminant `life`     |          4 |      14 |
| declared pair, Discriminant `stack`    |          3 |      11 |
| declared pair, Discriminant `sequence` |          2 |       7 |
| undeclared (two `must` positions)      |         82 |     316 |
| owner × owner                          |         19 |      19 |

52 of the 134 refused `must` judgements are halves of a declared Minimal
Pair; 82 oppose a `must` position no pair links them to. Each row is a
detail the Generated Vector does not see.

**The curve**, on 1,458 game questions (58 owner, 1,400 Synthetic) asked
against the 2,851 kept entries (535 units), 695 right:

`p = σ(2.145 + 0.330·ln(confidence) − 0.791·ln(candidates))`

| confidence fifth | right     | fitted | pull above chance |
| ---------------- | --------- | -----: | ----------------: |
| 0.00–0.00906     | 126 / 291 |  36.3% |              5.8% |
| 0.00906–0.0138   | 129 / 292 |  44.0% |             12.1% |
| 0.0138–0.0189    | 133 / 291 |  46.3% |             16.9% |
| 0.0189–0.0307    | 122 / 292 |  50.1% |             22.0% |
| 0.0307–0.410     | 185 / 292 |  58.5% |             33.4% |

The slope is +0.330, against § 8's −0.009 and § 2's 0.26: the curve rises
again, and the pull is no longer 0.

| split                         |     n | right |  slope | right by confidence fifth, low → high |
| ----------------------------- | ----: | ----: | -----: | ------------------------------------- |
| asked of owner                |    58 | 48.3% |  1.238 | 27 / 33 / 55 / 33 / 92%               |
| asked of Synthetic            | 1,400 | 47.6% |  0.319 | 44 / 43 / 46 / 42 / 63%               |
| nearest supporter `must` tier |    18 | 38.9% | −1.968 | 100 / 0 / 33 / 75 / 0%                |
| nearest supporter owner       |    91 | 50.5% |  0.387 | 50 / 28 / 44 / 56 / 74%               |
| nearest supporter Synthetic   | 1,349 | 47.6% |  0.332 | 42 / 44 / 46 / 42 / 63%               |

The owner's 58 questions and the 18 answered by a `must` supporter are too
few to read a slope from; the Synthetic rows carry the fit. In both the rise
sits in the top fifth: below a confidence of about 0.03 a proposal is right
42–46% of the time whatever its confidence.

**What each rule moved**, on the same offered entries:

| store                                    | entries kept | refused (judgements) | game questions | slope, game questions | `must` questions right | slope, `must` questions |
| ---------------------------------------- | -----------: | -------------------: | -------------: | --------------------: | ---------------------: | ----------------------: |
| § 8: by entry, every entry asked         |        3,378 |                    — |              — |                −0.009 |                  49.0% |                  −0.148 |
| rules 2 and 3, no gate                   |        3,384 |                    0 |          1,477 |                +0.217 |                  49.9% |                  −0.142 |
| gate at ε = 0 (identical positions only) |        3,316 |              68 (18) |          1,477 |                +0.218 |                  51.3% |                  −0.004 |
| ε = 6                                    |        3,124 |             260 (75) |          1,467 |                +0.306 |                  56.5% |                  +0.302 |
| **ε = 14**                               |    **2,851** |        **533 (153)** |      **1,458** |            **+0.330** |              **59.9%** |              **+0.534** |
| ε = 25                                   |        2,428 |            956 (270) |          1,447 |                +0.327 |                  63.5% |                  +0.848 |
| ε = 46                                   |        1,771 |          1,613 (493) |          1,375 |                +0.407 |                  68.8% |                  +1.079 |

(§ 8's row is the whole-store curve, not a game-question slope. The `must`
questions are never fitted; they are asked here only to show what the gate
does to them.)

- Rules 2 and 3 alone take the slope from −0.009 to +0.217.
- The gate adds the rest, and by ε = 6 most of it. Between 6 and 25 the
  game-question slope does not move (0.306 / 0.330 / 0.327): the choice of ε
  in that range decides how much of the `must` tier teaches, not the curve.
- A wider gate keeps buying `must` questions answered right, at the price of
  the tier: ε = 25 refuses 926 `must` entries, ε = 46 refuses 1,511 and
  starts on the Synthetic entries.

### 9.4 The held-out fifth under `playbook-calibrated-scale-1`

> **Measured at** `7aa5ad9ae` on 2026-12-09, Rome, same machine.
> `BLADE_MUST_SIDE=held-out bun run test:blade`, alone and then with
> `BLADE_PLAYBOOK=<export>` (the one file of § 9.3),
> `BLADE_PLAYBOOK_CALIBRATION=<export>.calibration.json` and
> `BLADE_VARIANT=playbook-calibrated-scale-1`.

| arm                                         | passed | red | skipped |
| ------------------------------------------- | -----: | --: | ------: |
| the Brain alone                             |    184 |   0 |      21 |
| calibrated pull at scale 1, the § 9.3 store |    182 |   2 |      21 |

§ 8's 0 red under this arm was the Brain alone (a pull of 0). This is the
first run where the held-out fifth is pulled. Both reds are red on all five
seeds and green under the Brain alone. Each was read again with no search:
the proposal on the entry's root, its pull, the entries behind it.

| entry                                                          | proposal                  | meets it | nearest | confidence | pull | candidates | supporters            |
| -------------------------------------------------------------- | ------------------------- | -------- | ------: | ---------: | ---: | ---------: | --------------------- |
| reanimation: Reanimate takes the target its life can pay for   | pass                      | no       |      14 |      0.122 | 0.46 |          3 | 4, all `must` (14–60) |
| as-enters choice: takes the haste when attacking now is lethal | resolution choice, accept | no       |      47 |      0.040 | 0.26 |          2 | 5, all `must` (47–58) |

- **Reanimate: a near `must` hold from another position.** Four `must`
  entries propose the pass, each matching it exactly, the nearest at 14: the
  variant scale, so by rule 1 an opposing entry. The gate could not refuse
  it: the position it opposes is held out, and the gate reads the store
  alone.
- **The as-enters choice: a far proposal on a loose match.** The nearest
  supporter is 47 away and no supporter's move matches the candidate closely
  (change distance 0.65–2.0). The pull is still 0.26.
- **Both pulls come off a curve the supporters were not fitted on.** Every
  supporter is a `must` entry. The curve is fitted on game questions, where
  a confidence above 0.03 is the top fifth and a `must` supporter is the
  nearest in 18 of 1,458. A `must` question asked of `must` entries reaches
  these confidences routinely (§ 9.1's median of 0.139) and is right 59.9% of
  the time after the gate (§ 9.3). Rule 3 keeps the flat `must` questions out
  of the fit; it does not make the fitted curve describe them.

### 9.5 For the owner

- The three rules did what they were chosen for: the curve rises again
  (+0.330), and no rule reads a source to decide a pull.
- **Scale 1 is not clean on the held-out fifth: 2 red of 184**, both
  proposals supported by `must` entries alone, both green under the Brain
  alone. No scale is tared here; `playbookRootWeight` stays 0 in the shipped
  vector.
- What the two reds leave open, for a ruling and not decided here: whether
  the `must` proposals need their own reading of the confidence (the curve
  is fitted where they hardly appear), or the tare simply stops below the
  scale that turns them red.
- No exam Verdict was read to fit, to choose ε or to choose a rule. § 9.1's
  one exam table chose nothing.
