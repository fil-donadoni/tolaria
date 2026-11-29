# The Prototype gate, and the four gates read together (issue #10864, ADR 0186)

> **Measured at** 2026-11-29, 09:40–12:10 Rome, on the experiment branch
> `exp/prototype-gate-10864` at `77692fd81`: the base tip `55a463757`
> (`origin/staging`) plus one commit that writes the fitted table into
> `generatedVector/committedWeights.ts` and the joint fit's hand-written
> weights into the `generated-vector` search variant. The branch is never
> merged. Corpus: 669 Verdicts, 558 on the fit side, 111 on the exam (hash
> side 24, rule side 87). MacBook runner (Apple M1 Pro, 8 cores), load average
> 7–25 throughout; the `must` tier ran on GitHub-hosted runners. The scripts
> that are not in the repository are named where they are used. Re-run before
> quoting a number against a later Bot, lock or table.

**Question.** ADR 0186 lets the Evaluation grow a vector generated from card
data, fitted behind four gates. The last one, the Prototype gate, runs the Bot
with a fitted table against today's weights: does the exam improve, and what
does a leaf cost? Then: read with the Census, Judge and Ceiling gates, should
the direction continue?

**Verdict up front: the Prototype gate FAILS its pass rule, on the first of
three conditions, by one pair of 449.**

| condition (confirmed before the run)                 | today's weights | prototype      | reading                          |
| ---------------------------------------------------- | --------------- | -------------- | -------------------------------- |
| eval agreement on the exam, at least 3.0 points more | 370/449, 82.4%  | 383/449, 85.3% | **fail**: +2.9, one pair short   |
| pick agreement on the exam (strict), not below       | 43/111, 38.7%   | 48/111, 43.2%  | **pass**: seeds 272 → 271 of 555 |
| ms per iteration, at most +10% in every engine       | 1.00            | 0.98–1.01      | **pass**: no engine above +2.4%  |

Beside the rule: **8 `must` entries turn red** under the prototype (35 of
3,326 seeds); every one is ROBUST under today's weights, so none passed by
noise. And the table carries **no weight on any `need.*` column**, so the
Tron Line, which the Ceiling gate handed to this gate, is not moved.

**Recommendation: stop** — § 6. **Ruling, 2026-11-29: the owner rules
"continue"** — § 8, and ADR 0186 Amendment I.

## 1. The pass rule

Confirmed by the owner on 2026-11-29 before any run, and posted on issue
#10864. The gate passes when all three hold, both arms measured on one tip
and one Verdict Lock:

1. Eval agreement on the exam is at least 3.0 points above today's weights.
2. Pick agreement on the exam is not below today's: the strict count
   (verdicts whose every seed picks an allowed move, 400 iterations × 5
   seeds). The seed-averaged rate is reported, not ruled on.
3. Milliseconds per iteration on field boards grow by no more than 10% in
   every engine family (Chromium, WebKit, Gecko), read as the median over the
   boards of each family.

Fixed before the exam was read: the table is fitted once, on the fit side,
with the default pull and no Card Residual; `must` reds are classified and
are not part of the rule.

## 2. The prototype

`runGeneratedWeightFit` (issue #10863) over the committed corpus, default
knobs (δ = 100, λ = 0.05, λ_gen = 1, 4,000 steps), run once through a scratch
spec that writes the fit's table instead of its report. The exam side is
dropped before a position is rebuilt.

| the fit, fit side only (645 pairs from 558 Verdicts) | without the columns | with   |
| ---------------------------------------------------- | ------------------- | ------ |
| loss                                                 | 0.5723              | 0.5306 |
| pairs ordered (Δ > 0)                                | 527                 | 567    |
| pairs separated (Δ ≥ δ)                              | 322                 | 330    |
| Minimal Pairs with both halves satisfied (of 51)     | 21                  | 25     |
| Minimal Pairs with neither half satisfied            | 5                   | 1      |

- **The table:** 412 columns with a weight, 162 loaded columns left at zero.
  By family: `op` 178, `cost` 79, `mana` 34, `kw` 33, `type` 33, `aim` 24,
  `cards` 12, `shield` 9, `counter` 7, `life` 2, `hidden` 1, **`need` 0**.
  The largest weights are mana and cost counts (`mana.now.G.self` +4.55,
  `cost.manaValue.graveyard.self` +3.38, `cost.manaValue.hand.self` −3.27).
- **The hand-written weights:** the joint fit moves 28 of them, by under 2%
  each except `latent.boardRemoval` (159.8 → 170.7, +6.8%),
  `graveyardReachFraction` (0.165 → 0.156, −5.6%) and `permanentWeight`
  (5.22 → 5.11, −2.2%).
- **What "the prototype" is:** both together. The `generated-vector` variant
  reads the table and the 28 displaced weights; everything else is the base.
  The base arm is the same commit with no variant, which is today's Bot (the
  table is read by the variant alone).

## 3. The exam

### Eval agreement: does the Evaluation alone order the pairs as the player did?

`collectVerdictReport` then `heldOutEvalAgreement` under each arm's weights
(scratch spec, 33 s). 118 timing pairs are left out in both arms, as in the
baseline note.

| Decision Class    | today's weights | prototype   | moved |
| ----------------- | --------------- | ----------- | ----- |
| activate          | 24/37           | 30/37       | +6    |
| cast              | 53/65           | 53/65       | 0     |
| declare-attackers | 50/65           | 50/65       | 0     |
| declare-blockers  | 72/76           | 72/76       | 0     |
| land-drop         | 37/53           | 41/53       | +4    |
| optional-payment  | 1/2             | 1/2         | 0     |
| pass              | 133/145         | 133/145     | 0     |
| resolution-choice | 0/6             | 3/6         | +3    |
| **all**           | **370/449**     | **383/449** | +13   |
| share             | 82.4%           | 85.3%       | +2.9  |

Only the total and `pass` clear n = 100; every other class is indicative.

- **The bar was 384.** 370/449 plus 3.0 points is 383.47 pairs. The
  prototype reads 383: +2.895 points, one pair short.
- **Base moved since the baseline note** (367/449 on 2026-11-27 at
  `b9549cbb4`): 123 commits later, 11 of them touching the fitted weights,
  today's weights read 370.
- **14 pairs gained, 1 lost.** Seven of the 14 were exact ties under today's
  weights (Δ = 0) that the table breaks by 0.2 to 3.9 margin points, far
  under the fit's own margin of 100. Three more go from −1.0 or −2.8 to under
  +4. The gain is real in count and thin in size.
- **The gain sits in three classes** (`activate`, `land-drop`,
  `resolution-choice`), the ones the Census gate found blind or
  contradictory. `cast`, the attack and block classes and `pass` do not move
  by one pair.

### Pick agreement: does the whole Bot play the player's move?

`bun run verdicts:pick-agreement`, once with no variant and once with
`BLADE_VARIANT=generated-vector`: 400 iterations × 5 seeds a verdict, 0
unsearchable and 0 Indifferent in both arms.

Strict count, then the seeds that agreed.

| Decision Class    | today's weights      | prototype            |
| ----------------- | -------------------- | -------------------- |
| activate          | 3/10 · 16/50         | 3/10 · 15/50         |
| cast              | 10/24 · 58/120       | 11/24 · 57/120       |
| declare-attackers | 6/14 · 42/70         | 6/14 · 39/70         |
| declare-blockers  | 2/6 · 12/30          | 3/6 · 15/30          |
| land-drop         | 7/26 · 51/130        | 8/26 · 56/130        |
| optional-payment  | 0/2 · 6/10           | 1/2 · 5/10           |
| pass              | 15/27 · 87/135       | 16/27 · 84/135       |
| resolution-choice | 0/2 · 0/10           | 0/2 · 0/10           |
| **all**           | **43/111 · 272/555** | **48/111 · 271/555** |
| share             | 38.7% · 49.0%        | 43.2% · 48.8%        |

Timing verdicts: 17/44 against 18/44. Everything else: 26/67 against 30/67.
Every class is indicative (the largest has n = 27); only the total reads.

- **The condition passes: 48 is not below 43.** Nine verdicts gain the strict
  count and four lose it.
- **The seed-averaged rate does not move**: 272 against 271 of 555. Seven of
  the nine gains were verdicts today's Bot already played on two to four of
  five seeds. The prototype is less mixed (12 verdicts split across seeds,
  against 23) and misses more outright (51 verdicts on no seed, against 45).
  It settles ties; it does not find more of the players' moves.
- **+5 on the strict count is inside the seed band.** The baseline note put
  it at about 16: a Bot that moves the strict count by less has not been
  shown to differ.
- **Today's Bot reads lower than two days ago.** The baseline note measured
  51/111 and 295/555 on 2026-11-27 at `b9549cbb4`; the same lock at
  `55a463757` reads 43/111 and 272/555. Nothing in this note explains the
  drop: the base moved by 123 commits, 11 of them touching the fitted weights. It is the
  base arm of this comparison either way, and it is worth its own look.

## 4. The `must` tier

`blade-census.yml` on GitHub-hosted runners at `77692fd81`, every `must`
entry at its declared budget and seeds: base (run 46244881276) and
`generated-vector` (run 46244887862). 687 entries, 3,326 (entry, seed) jobs.

| arm             | red entries | red seeds |
| --------------- | ----------- | --------- |
| today's weights | 0 / 687     | 0         |
| prototype       | 8 / 687     | 35        |

Each red entry was then probed locally (`bun run blade:probe <label>
--variant generated-vector`): 20 wide seeds at half, the declared and double
budget under today's weights, the robustness audit, and 20 seeds under the
prototype. The Evaluation's own margin on the entry's pair, where the fit
reads one, is from the full-corpus report under each arm.

| entry                                                               | today, 20 seeds (½× / 1× / 2×) | decided by today                  | prototype, 20 seeds | what the fit saw                                        | class                |
| ------------------------------------------------------------------- | ------------------------------ | --------------------------------- | ------------------- | ------------------------------------------------------- | -------------------- |
| witnessed placement: plays the creature when what it saw is a blank | 20 / 20 / 20                   | mean reward (13 of 20)            | 2                   | nothing: a predicate entry                              | real regression      |
| poison clock: Terror takes the infect Bears over the Hill Giant     | 20 / 20 / 20                   | mean reward                       | 12                  | both pairs, still ordered right (+54 → +52 the low one) | real regression      |
| protection colour choice: the lethal threat's colour wins           | 20 / 20 / 20                   | mean reward                       | 0                   | nothing: half of a pair that is not fitted              | real regression      |
| counterspell: Mana Drain holds against a Savannah Lions             | 20 / 20 / 20                   | material tie-break                | 0                   | the pair: +11.9 → −15.2                                 | real regression      |
| surveil: keeps a castable planeswalker on top                       | 20 / 20 / 20                   | tie-break, then mean reward at 2× | 2                   | the pair: 0.0 → −21.1                                   | right by a tie-break |
| provoke pair: leaves a tapped large creature tapped                 | 20 / 20 / 20                   | material tie-break                | 0                   | nothing: half of a pair that is not fitted              | right by a tie-break |
| optional collect evidence: pays it to stun the only blocker         | 20 / 20 / 20                   | material tie-break                | 0                   | nothing: a predicate entry                              | right by a tie-break |
| entomb: buries the self-reachable card, not the bigger body         | 20 / 20 / 20                   | material tie-break                | 0                   | nothing: half of a pair that is not fitted              | right by a tie-break |

The three classes the issue asks for:

- **Passes by noise: none.** All eight are ROBUST: 20 of 20 at every budget,
  10 of 10 under both jitters. The prototype's reds are not seeds falling the
  other way; seven of the eight fail on at least 18 of 20 seeds.
- **Real regression: four.** Today's Bot plays these on its own value
  (rollout mean reward, or an Evaluation margin above zero), and the
  prototype's value points the other way. In `poison clock` the one-ply
  Evaluation still orders the pair right and the search does not, on 8 of 20
  seeds, through an announcement variant.
- **A position the old weights got right without reading it: four.** Today's
  weights give both candidates one value and a root tie-break picks the
  right one. The table gives the two candidates different values, in the
  wrong direction, and the tie-break is never reached. The old weights did
  not know the answer either; a hand-written rule did.

**Five of the eight are positions the fit could not read**: two predicate
entries, which the lowering to Eval Pairs drops, and three halves of Minimal
Pairs that are not fitted. Nothing pulls a column's weight back there. The
two it did read and still broke (`surveil`, `Mana Drain`) were under the
margin before and after, so the fit counted neither as newly broken.

## 5. Milliseconds per iteration

The method of `generated-vector-leaf-cost.md`: one bundle of the real search,
each board searched under base and under the variant in interleaved rounds
whose order alternates, one warm-up round discarded, the ratio of a board the
median of its per-round ratios. In Node the clock is the process CPU clock
(`run-generated.mjs`, 60 iterations, 5 rounds). In the browsers it is the
wall clock on the page's main thread (a scratch runner on the same bundle
through Playwright, 40 iterations; 11 rounds on the field boards, 5 on the
self-played ones).

**The field boards are two, not four.** The four production rows of
`rollout-policy-cost.md` no longer exist, and of the 19 vs-Bot games tried
from Sentry's last seven days only two still have a stored row. One of
those is a forced pass and has no search. So: one production row
(`jh70mtmk`, a Chromium game, a late board of 21 permanents) and the
committed wide board of issue #10755 (30 permanents, a real game's position
written as a spec). The seven self-played late-game boards of the leaf-cost
note are read beside them. No Gecko or WebKit game's own row was available:
every board is searched in all three engines.

Ratio of the prototype to base, milliseconds per completed iteration:

| board                               | permanents | Chromium 151 | WebKit 26.5 | Firefox 153 | Node 24 (CPU) |
| ----------------------------------- | ---------- | ------------ | ----------- | ----------- | ------------- |
| field `jh70mtmk`                    | 21         | 0.990        | 1.027       | 1.024       | 0.984         |
| wide board, issue #10755            | 30         | 0.970        | 0.980       | 1.005       | 0.942         |
| mono-green-stompy v white-weenie, 7 | 21         | 1.016        | 1.040       | 1.048       | 1.012         |
| uw-control v mono-black, 3          | 23         | 0.925        | 0.953       | 0.948       | 0.970         |
| erhnamgeddon v robots, 5            | 15         | 0.812        | 0.825       | 0.819       | 0.906         |
| bg-sacrifice v rg-kicker, 11        | 19         | 1.143        | 1.144       | 1.165       | 1.050         |
| le-deck v mono-r-aggro, 2           | 11         | 0.957        | 0.921       | 0.956       | 0.938         |
| mono-u-tempo v gueddon, 4           | 16         | 1.013        | 1.055       | 1.080       | 1.060         |
| channel-fireball v mono-black, 8    | 17         | 1.029        | 1.010       | 1.032       | 1.031         |
| **median, the two field boards**    |            | **0.980**    | **1.003**   | **1.014**   | 0.963         |
| median, all nine                    |            | 0.990        | 1.010       | 1.024       | 0.984         |

Base milliseconds per iteration on the field row: Chromium 47.9, WebKit 61.9,
Firefox 77.3; on the wide board 74.8, 73.0 and 101.6.

- **Condition 3 passes in every engine**, on the field boards and on all
  nine: no family's median is above +2.4%.
- **A fitted table changes the tree, not only the leaf.** Unlike the empty
  table of the leaf-cost note, the two arms now search different trees, and
  a board's ratio is mostly that: `erhnamgeddon v robots` reads 0.81 to 0.91
  and `bg-sacrifice v rg-kicker` 1.05 to 1.17 in every engine alike, the
  same sign and size on three engines and two clocks. The Evaluation alone
  costs +2% to +11% a call in Node (median +4.4%, one board −3.5%), as it
  did with the empty table.
- **Two boards are thin for a per-family median.** The claim that holds is
  the weaker one: on nine boards and four engines the largest single ratio
  is 1.165, and no median is near 1.10.

## 6. The four gates together

| gate      | pass rule                                                                 | reading                                                                                            | verdict                   |
| --------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------- |
| Census    | the vector separates at least half of the blind Eval Pairs                | 13 of 29, then 33 of 37 once five families were added (issue #11125)                               | fail, then pass           |
| Judge     | a model beats the Brain by 10 points in a class, and 90% on `must`        | every model clears `must`; `land-drop` and `activate` robust for all three, the rest thin          | pass, on two classes      |
| Ceiling   | a forced guide plays both Lines' first move and carries Amulet to its end | Amulet stops at a root rule, Tron at the Evaluation of the intermediate position                   | fail, and not for a guide |
| Prototype | +3.0 points of eval agreement, pick agreement not below, cost within 10%  | +2.9 points, one pair short; picks 43 → 48 strict, 272 → 271 seeds; cost within 2.4%; 8 `must` red | fail, by one pair         |

Notes: `generated-vector-census-gate.md`, `judge-gate-language-model-vs-brain.md`,
`ceiling-gate-forced-guide.md`, and this one.

What the four say when read as one:

1. **The vector sees more, and the fit can use it — on the pairs it is
   shown.** Blind pairs go 37 → 4, contradictory ones 37 → 21, Minimal Pairs
   with neither half satisfied 5 → 1. On the exam the Evaluation gains 13
   pairs, all in the classes the Census named.
2. **The gain is not shown to reach the move.** The strict count rises by
   5, inside the seed band, and the seed-averaged rate is 272 against 271.
   The baseline note already said it: ordering the pairs right is far from
   playing the move.
3. **A wide table moves positions nobody showed it.** Eight ROBUST `must`
   entries break, five of them invisible to the fit. ADR 0186 expected a
   wide refit to move Test Positions that pass by noise; these do not pass by
   noise. Today's 36 weights leave many candidate pairs exactly tied, and the
   Bot's tie-breaks, which are hand-written and frozen, decide them. 412
   weights untie them, at sizes (0.2 to 21 margin points) the fit never had a
   reason to get right.
4. **The two reference Lines are where they were.** The table has no weight
   on a `need` column: the family reads zero at a leaf
   (`docs/findings/10862-need-family-reads-zero-at-every-leaf.md`) and no
   fit-side pair loads it. Run locally at the Chromium budget (387), three
   seeds, the Tron Line still stops at decision 1 in both arms. The Amulet
   Line stops at decision 1 under today's weights and at decision 3 under the
   prototype — the `last-window-deferral` root rule of the Ceiling note.
   Three seeds on one machine: an indication.
5. **Cost was never the obstacle.** The fear behind the fourth gate's second
   clause did not materialise in any engine.
6. **The labels are not the bottleneck the direction assumed.** The Judge
   gate admits a model as a teacher in two classes with confidence. The
   prototype's failure is not a shortage of labels in those classes; it is
   that a fitted Evaluation, better on pairs, does not play better.

**Recommendation: stop the direction at this gate.** The rule the owner
confirmed before the run fails, and ADR 0186 says a failed gate ends the
direction. The miss is one pair of 449, which no reading of this size can
tell from a pass — or from half the gain. So the recommendation does not
rest on that pair. It rests on what stands beside it: Bot strength is pick
agreement (ADR 0138), and there the prototype is level with today's Bot on
555 seeds; it breaks eight `must` entries that today's Bot plays on every
seed, so it could not ship as fitted; and it leaves both reference Lines
where the Ceiling gate found them. What was bought is 13 pairs of ordering,
half of them ties broken by a few margin points. Re-fitting with another
pull, or adding the eight entries to the fit, would be tuning against the
exam after reading it, which the rule was written to prevent.

What stopping keeps, if the owner so rules:

- **The generated vector as an instrument.** It ships behind a variant with
  an empty table and costs nothing. As a census it names what the 36 terms
  cannot see (`verdict-coverage.spec.ts`), which is how issue #11125's
  families were found. That use needs no fitted weight.
- **The enlarged exam.** 111 player Verdicts the fit never read is the first
  held-out side large enough to read a total on.
- **The two findings of the Ceiling gate**, which no gate of this PRD fixes:
  the `last-window-deferral` rule's false premise on a sorcery-speed payoff,
  and an Evaluation that cannot value a position one tutor from its payoff.

What the case for continuing would be, so the owner rules on both: two of
three conditions pass and the third is missed by one pair of 449; the eval
gain is positive in every class that moved and negative in none; pick
agreement is not below on either count; cost is no obstacle; and five of the
eight `must` reds are positions the fit was never shown, which lowering
predicate entries and unfitted pairs to it would address. The table was
fitted on today's 558 Verdicts alone: what the second PRD would add, labels
at volume, was not tested here. Continuing would mean a second prototype
with the `must` tier inside the fit and a new rule registered before it —
not this table.

## 7. What this does not claim

- Nothing per Decision Class beyond the total: no class but `pass` on eval
  agreement has n ≥ 100.
- Nothing about another pull, a Card Residual, or crossings chosen by
  Factors (ADR 0186 Decision 5): one table was fitted, by the rule.
- Nothing about Synthetic Verdicts as training data: none was used. The fit
  read the same 558 Verdicts as today's weights.
- The cost figures are ratios on a loaded machine; the absolute columns do
  not compare across runs.

## 8. The ruling

The owner read this note's findings on 2026-11-29 and ruled against its
recommendation: **continue**. A miss of one pair of 449 counts as a pass;
eight `must` entries are an acceptable cost of a new Evaluation; and the
exam is to be read again once the examples have grown by one to three orders
of magnitude, with labels the owner validates. The fitted table of this
reading is not adopted. The freeze stands and no Promotion runs yet, so the 111 Verdicts of this reading are still on the exam at the next one.

The same conversation showed that the owner's intent from the start was a
store of cases queried by similarity (a vector database), which is not what
ADR 0186 specifies or what these gates measured. ADR 0186 Amendment I
records both, and hands the second to a grill of its own.

## Reproduce

```bash
git checkout exp/prototype-gate-10864          # 77692fd81
# eval agreement and the fit: scratch specs, not committed (see § 2, § 3)
bun run gate:run verdicts:pick-agreement                                # base
BLADE_VARIANT=generated-vector bun run gate:run verdicts:pick-agreement # prototype
gh workflow run blade-census.yml -f ref=exp/prototype-gate-10864 -f variant=
gh workflow run blade-census.yml -f ref=exp/prototype-gate-10864 -f variant=generated-vector
bun run blade:census --diff base.json prototype.json
bun run blade:probe "<label>" --variant generated-vector
B=docs/research/scripts/brain-bench
node $B/run-generated.mjs build /tmp/generated.js
node $B/run-generated.mjs speed /tmp/generated.js /tmp/speed.json \
     --field <fixture.json> --field $B/positions/wide-board-issue-10755.json \
     --selfplay mono-green-stompy:white-weenie:7 … --iterations 60 --rounds 5
```
