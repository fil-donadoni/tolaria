# The Playbook Policy in the Bot: weight, paired games, exam agreement (issue #13712)

> **Dated:** 2026-12-23, Rome. First run on Tolaria `5da60d21ad`, second run on
> `3d04e48bba` (branch of issue #13712 before its rebase; same search code), private `e210d8b`
> (`policy.export --unserved`, private PR #36). MacBook, in process, no
> service. Aggregates only.

**Short answer.** At weight 1 the Policy does not make the Bot win more. Two
paired runs, the second with the proposal restricted to the admitted Decision
Classes, both read an interval around zero. The Policy does not go to staging;
the owner decides what comes next. An exploratory reading made afterwards says
where to look: **43% of the picks the Policy changed did not land in the class
it proposed**, and those are the ones that read badly.

## What was run

- **Policy**: three fits (seeds 12505, 12506, 12507) on the pilot store of
  issue #13806 (4,914 entries), the store as it stood on 2026-12-21.
- **Games**: 72 decks of the population, each once per fit in the focus seat
  against a deck of its own pool, 100 iterations, game seeds 13712, 23712 and
  33712, played with and without the Policy. 216 planned, 45 on the exam side
  and never played, 171 played.
- **First run**: every proposal. **Second run**: a proposal is kept only when
  the proposed move is a mulligan, a pass, a land drop or a declaration of
  attackers. Its `without` arm is the first run's, so the two runs are **not
  independent**.
- The reading rule was written on the issue before each run's results. The
  second run was the last one the rule allowed.

## The three conditions (PRD issue #13792)

| Condition | First run | Second run |
| --- | --- | --- |
| 1. `must` tier green | **not held**: 5 red, in each of the 3 fits | **not held**: the same 5, in each of the 3 fits |
| 2. Exam agreement not below the Brain alone | **held**: 80, 82, 80 of 177 against 80 | **not held in every fit**: 80, 80, 78 against 80 |
| 3. Paired games: no fewer wins with the Policy | **not shown either way**: −2.6 points (−11.1 to +6.0) | **not shown either way**: −1.9 points (−9.5 to +5.6) |

**Outcome.** First run: Null. Second run: Null on the games. On the exam the
rule did not say how to read fits that disagree: two fits equal the Brain
alone and one is two Verdicts below it, which taken alone would read Negative.
Null or Negative, the consequence is the same: no third run, no staging, the
owner decides.

## The weight and the `must` tier

The ladder is issue #13809's (`playbook-policy-must-floor.md`): 5, 5 and 9 red
at weights 1, 2 and 4. No weight is green, so weight 1 was measured, its reds
named:

- cheat into play: activates Sneak Attack at the beginning of combat
- decision-cost mana: converts two creatures into a lethal Lava Axe (#3990)
- Self-damaging land drop: passes instead of a Fastbond land drop at 1 life
- reanimation: Goryo's Vengeance returns the strongest legend before combat
- sacrifice outlet: Goblin Bombardment takes the blocked creature before it dies

The restriction clears none of them. These are the reds of the frozen Policy.
Since then two lessons (issue #13919) took the tier to 3 red, and the column
of issue #13882 reads Fastbond green; Sneak Attack (issue #13935) and Lava Axe
(issue #13936) are open. None of that is in the games below.

## Exam agreement

177 graded Verdicts, 400 iterations × 5 seeds. Each cell: Verdicts right on
every seed, then the share of single seeds that are right.

First run, every proposal:

| Decision Class | n | Brain alone | fit 12505 | fit 12506 | fit 12507 |
| --- | ---: | ---: | ---: | ---: | ---: |
| **all** | 177 | 80 · 54.0% | 80 · 53.2% | 82 · 52.2% | 80 · 52.3% |
| pass | 48 | 25 · 59.2% | 25 · 57.9% | 25 · 56.7% | 25 · 57.9% |
| land-drop | 38 | 18 · 55.8% | 16 · 51.6% | 17 · 47.4% | 16 · 47.4% |
| cast | 34 | 15 · 51.8% | 14 · 50.6% | 16 · 52.4% | 16 · 54.1% |
| declare-attackers | 22 | 13 · 72.7% | 15 · 78.2% | 14 · 75.5% | 14 · 73.6% |
| activate | 15 | 5 · 42.7% | 6 · 42.7% | 6 · 45.3% | 5 · 41.3% |
| declare-blockers | 10 | 3 · 38.0% | 3 · 38.0% | 3 · 38.0% | 3 · 38.0% |
| resolution-choice | 7 | 1 · 20.0% | 1 · 20.0% | 1 · 20.0% | 1 · 20.0% |
| optional-payment | 3 | 0 · 26.7% | 0 · 26.7% | 0 · 26.7% | 0 · 26.7% |

Second run, restricted:

| Decision Class | n | Brain alone | fit 12505 | fit 12506 | fit 12507 |
| --- | ---: | ---: | ---: | ---: | ---: |
| **all** | 177 | 80 · 54.0% | 80 · 53.1% | 80 · 51.9% | 78 · 51.9% |
| pass | 48 | 25 · 59.2% | 25 · 57.9% | 25 · 56.7% | 25 · 57.9% |
| land-drop | 38 | 18 · 55.8% | 16 · 51.6% | 17 · 47.4% | 16 · 47.4% |
| cast | 34 | 15 · 51.8% | 15 · 51.2% | 15 · 51.2% | 15 · 52.4% |
| declare-attackers | 22 | 13 · 72.7% | 15 · 78.2% | 14 · 75.5% | 14 · 73.6% |
| activate | 15 | 5 · 42.7% | 5 · 40.0% | 5 · 44.0% | 4 · 40.0% |
| declare-blockers | 10 | 3 · 38.0% | 3 · 38.0% | 3 · 38.0% | 3 · 38.0% |
| resolution-choice | 7 | 1 · 20.0% | 1 · 20.0% | 1 · 20.0% | 1 · 20.0% |
| optional-payment | 3 | 0 · 26.7% | 0 · 26.7% | 0 · 26.7% | 0 · 26.7% |

Single seeds, Policy − Brain, in points: first run −0.8 (−2.9 to 1.3), −1.8
(−3.8 to 0.2), −1.7 (−3.7 to 0.3); second run −0.9 (−3.0 to 1.2), −2.1 (−4.1
to −0.2), −2.1 (−4.1 to −0.2). All six point down and two exclude zero.

Beside them, on the same 177: the Policy alone, with no search, is right on
115 (65%), likeness on 70, the judge on 152 (issue #12508). The Policy knows
more than the Bot does and the root pull does not carry it across.

## Paired games

| | First run | Second run |
| --- | ---: | ---: |
| Pairs decided in both arms | 156 | 154 |
| Won without the Policy | 71 (45.5%) | 72 (46.8%) |
| Won with the Policy | 67 (42.9%) | 69 (44.8%) |
| Won only with / only without | 21 / 25 | 16 / 19 |
| **Paired difference** | **−2.6 (−11.1 to +6.0)** | **−1.9 (−9.5 to +5.6)** |
| Fit 12505 | −5.9 (−21.8 to +10.0) | −7.7 (−19.5 to +4.2) |
| Fit 12506 | +1.9 (−11.3 to +15.1) | +1.9 (−11.8 to +15.6) |
| Fit 12507 | −3.9 (−19.4 to +11.6) | +0.0 (−13.7 to +13.7) |
| Stopped at the time limit, with / without | 8 / 2 | 12 / 2 |

With about 155 pairs only an effect of some 8 points could have shown. Games
stopped at the limit leave the comparison, and the `with` arm loses more of
them, probably because it searches most decisions twice (not measured). Counting every undecided game
as not won gives −5.3 (−13.8 to +3.2) and −4.1 (−11.6 to +3.4): the outcome
does not change.

## Per Decision Class: how often the pick moved, and which way

"Moved" is a pick that differs from the same search, same seed, without the
pull. The class is that of the move played. The judge read the moved positions
that could be rebuilt: 1,832 in the first run, 1,386 in the second.

First run:

| Class played | moved / decisions | Policy arm right | Bot right | neither |
| --- | ---: | ---: | ---: | ---: |
| activate | 423/792 (53.4%) | 32/350 (9.1%) | 228/350 (65.1%) | 90/350 (25.7%) |
| cast | 575/1420 (40.5%) | 173/521 (33.2%) | 201/521 (38.6%) | 147/521 (28.2%) |
| declare-attackers | 141/409 (34.5%) | 47/130 (36.2%) | 40/130 (30.8%) | 43/130 (33.1%) |
| land-drop | 329/1014 (32.4%) | 127/284 (44.7%) | 96/284 (33.8%) | 61/284 (21.5%) |
| pass | 575/5451 (10.5%) | 334/544 (61.4%) | 145/544 (26.7%) | 65/544 (11.9%) |
| protocol | 3/12 (25.0%) | 1/3 (33.3%) | 2/3 (66.7%) | 0/3 (0.0%) |
| **all** | 2046/9996 (20.5%) | 714/1832 (39.0%) | 712/1832 (38.9%) | 406/1832 (22.2%) |

Second run:

| Class played | moved / decisions | Policy arm right | Bot right | neither |
| --- | ---: | ---: | ---: | ---: |
| activate | 323/723 (44.7%) | 21/290 (7.2%) | 195/290 (67.2%) | 74/290 (25.5%) |
| cast | 306/1449 (21.1%) | 51/281 (18.1%) | 166/281 (59.1%) | 64/281 (22.8%) |
| declare-attackers | 140/393 (35.6%) | 44/128 (34.4%) | 36/128 (28.1%) | 48/128 (37.5%) |
| land-drop | 309/996 (31.0%) | 132/268 (49.3%) | 74/268 (27.6%) | 62/268 (23.1%) |
| pass | 435/5065 (8.6%) | 336/419 (80.2%) | 64/419 (15.3%) | 19/419 (4.5%) |
| **all** | 1513/9522 (15.9%) | 584/1386 (42.1%) | 535/1386 (38.6%) | 267/1386 (19.3%) |

Neither run holds a mulligan decision. "All" also counts the classes the
Policy has no proposal for, where no pick can move (blocks, resolution
choices, optional payments, targeting): 898 decisions in the first run, 896
in the second, 7 of them `protocol`.

## Exploratory: the change often is not the Policy's advice

Read after both results, and part of no rule. The table above books every
moved pick to the Policy. But the pull changes the whole search, and the move
that comes out may be one the Policy never proposed: in the second run it
could not propose an activation, and 323 picks still moved to one.

| | First run | Second run |
| --- | ---: | ---: |
| Moved into the proposed class | 1,164 of 2,046 (56.9%) | 863 of 1,513 (57.0%) |
| — judged: Policy arm right / Bot right | 58.5% / 23.3% | 64.1% / 20.6% |
| Moved to another class | 882 (43.1%) | 650 (43.0%) |
| — judged: Policy arm right / Bot right | 12.7% / 59.8% | 12.5% / 62.9% |

By proposed class, judged picks that moved into it (Policy arm right / Bot
right): pass 83.3 / 13.2 and 83.5 / 13.5; land drop 44.3 / 34.1 and 49.3 /
27.6; attackers 36.2 / 30.8 and 34.4 / 28.1; cast 52.1 / 21.2 (first run);
activate 16.7 / 44.4 on 18 positions (first run).

- **The bad `activate` row is mostly not the Policy's.** Of the 350 judged
  picks that became an activation in the first run, 332 came from a proposal of
  another class.
- **A likely mechanism, not measured**: at 100 iterations the visits the pull
  buys for the proposed move are taken from the others, whose values get
  noisier, and one of them wins the final pick. A larger budget, or a pull that
  adds visits instead of taking them, would tell.
  **Measured since, and not the cause** (issue #14269,
  `playbook-policy-pull-added-visits.md`): the pick moves as often with another
  seed and no Policy.
- **Limits**: the same class is not always the same move, so 57% is an upper
  bound on proposals followed; and the judge's reading of single moves is not a
  win rate.

## Per deck, 150 decisions or more

Two or three pairs per deck: a description, not a comparison.

First run:

| focus deck         | decisions | moved            | pairs | won with | won without |
| ------------------ | --------- | ---------------- | ----- | -------- | ----------- |
| bant-scapeshift    | 230       | 31/230 (13.5%)   | 3     | 2/3      | 1/3         |
| bg-sacrifice       | 224       | 53/224 (23.7%)   | 3     | 1/3      | 1/3         |
| burn               | 394       | 55/394 (14.0%)   | 2     | 1/2      | 2/2         |
| dimir-midrange     | 247       | 71/247 (28.7%)   | 3     | 2/3      | 2/3         |
| elves              | 161       | 41/161 (25.5%)   | 3     | 0/3      | 1/3         |
| enchantress        | 239       | 47/239 (19.7%)   | 2     | 0/2      | 0/2         |
| erhnamgeddon       | 177       | 15/177 (8.5%)    | 1     | 1/1      | 1/1         |
| esper-blink        | 251       | 49/251 (19.5%)   | 3     | 1/3      | 2/3         |
| grow               | 165       | 34/165 (20.6%)   | 2     | 0/2      | 1/2         |
| hardened-scales    | 196       | 33/196 (16.8%)   | 3     | 2/3      | 1/3         |
| landstill          | 263       | 40/263 (15.2%)   | 2     | 1/2      | 0/2         |
| living-end         | 163       | 35/163 (21.5%)   | 2     | 0/2      | 0/2         |
| merfolk            | 200       | 34/200 (17.0%)   | 2     | 0/2      | 0/2         |
| mono-black-aggro   | 228       | 64/228 (28.1%)   | 3     | 2/3      | 3/3         |
| mono-u-tempo       | 172       | 35/172 (20.3%)   | 2     | 1/2      | 1/2         |
| psychatog          | 314       | 42/314 (13.4%)   | 3     | 2/3      | 1/3         |
| reanimator         | 156       | 20/156 (12.8%)   | 3     | 1/3      | 2/3         |
| rg-aggro           | 175       | 31/175 (17.7%)   | 3     | 1/3      | 0/3         |
| stasis             | 185       | 40/185 (21.6%)   | 3     | 0/3      | 0/3         |
| stiflenought       | 165       | 30/165 (18.2%)   | 3     | 1/3      | 2/3         |
| survival           | 443       | 90/443 (20.3%)   | 3     | 0/3      | 2/3         |
| temur-lessons      | 160       | 31/160 (19.4%)   | 2     | 0/2      | 2/2         |
| terrageddon        | 189       | 28/189 (14.8%)   | 2     | 2/2      | 1/2         |
| the-rock           | 207       | 17/207 (8.2%)    | 2     | 2/2      | 1/2         |
| uw-control         | 213       | 18/213 (8.5%)    | 2     | 2/2      | 1/2         |
| vc-esper-artifacts | 281       | 63/281 (22.4%)   | 3     | 1/3      | 1/3         |
| vc-lsv-uw-control  | 357       | 95/357 (26.6%)   | 3     | 1/3      | 2/3         |
| w-u-b-g-goryo-s    | 193       | 34/193 (17.6%)   | 2     | 1/2      | 1/2         |
| white-weenie       | 154       | 41/154 (26.6%)   | 3     | 1/3      | 1/3         |
| the other 42 decks | 3494      | 829/3494 (23.7%) | 83    | 38/83    | 38/83       |

Second run:

| focus deck         | decisions | moved            | pairs | won with | won without |
| ------------------ | --------- | ---------------- | ----- | -------- | ----------- |
| bant-scapeshift    | 188       | 29/188 (15.4%)   | 3     | 1/3      | 1/3         |
| bg-sacrifice       | 264       | 32/264 (12.1%)   | 3     | 1/3      | 1/3         |
| burn               | 277       | 36/277 (13.0%)   | 2     | 1/2      | 2/2         |
| dimir-midrange     | 205       | 41/205 (20.0%)   | 3     | 2/3      | 2/3         |
| elves              | 217       | 37/217 (17.1%)   | 3     | 0/3      | 1/3         |
| enchantress        | 162       | 18/162 (11.1%)   | 1     | 0/1      | 0/1         |
| esper-blink        | 211       | 25/211 (11.8%)   | 2     | 2/2      | 1/2         |
| grow               | 180       | 34/180 (18.9%)   | 2     | 1/2      | 1/2         |
| hardened-scales    | 196       | 19/196 (9.7%)    | 3     | 1/3      | 1/3         |
| izzet-prowess      | 153       | 19/153 (12.4%)   | 3     | 1/3      | 2/3         |
| living-end         | 154       | 31/154 (20.1%)   | 2     | 0/2      | 0/2         |
| mono-black-aggro   | 253       | 77/253 (30.4%)   | 3     | 3/3      | 3/3         |
| mono-red-combo     | 187       | 40/187 (21.4%)   | 2     | 0/2      | 0/2         |
| mono-u-tempo       | 166       | 22/166 (13.3%)   | 2     | 1/2      | 1/2         |
| parallax-replenish | 276       | 41/276 (14.9%)   | 2     | 0/2      | 1/2         |
| psychatog          | 256       | 39/256 (15.2%)   | 3     | 1/3      | 1/3         |
| sam-combo          | 152       | 10/152 (6.6%)    | 1     | 0/1      | 0/1         |
| stasis             | 206       | 35/206 (17.0%)   | 3     | 0/3      | 0/3         |
| stiflenought       | 218       | 33/218 (15.1%)   | 3     | 2/3      | 2/3         |
| survival           | 155       | 24/155 (15.5%)   | 3     | 0/3      | 2/3         |
| temur-lessons      | 227       | 39/227 (17.2%)   | 2     | 1/2      | 2/2         |
| the-rock           | 231       | 19/231 (8.2%)    | 2     | 2/2      | 1/2         |
| uw-control         | 254       | 18/254 (7.1%)    | 2     | 2/2      | 1/2         |
| uw-flash           | 154       | 12/154 (7.8%)    | 2     | 2/2      | 2/2         |
| vc-caleb-rg-aggro  | 174       | 48/174 (27.6%)   | 2     | 1/2      | 2/2         |
| vc-esper-artifacts | 179       | 43/179 (24.0%)   | 3     | 1/3      | 1/3         |
| vc-lsv-uw-control  | 427       | 59/427 (13.8%)   | 3     | 0/3      | 2/3         |
| w-u-b-g-goryo-s    | 166       | 20/166 (12.0%)   | 2     | 1/2      | 1/2         |
| the other 43 decks | 3634      | 613/3634 (16.9%) | 87    | 42/87    | 38/87       |

## What these numbers do not say

- They are about Policies fitted on the store and columns of 2026-12-21. The lessons and columns landed
  since are not in it.
- Its training vectors read the deciding seat's library as filler basics,
  while the live Bot reads its real decklist (issue #13934). The effect is
  unmeasured.
- Every fit was exported with `--unserved`: red on the suite of originals, it
  is a measurement pair and was never served.
- Times per decision are not comparable: the two arms ran under different
  loads of the same machine.

## Repeating it

`docs/guides/playbook-synthetic.md` § The Playbook Policy over the whole
field; the second run adds `--classes
mulligan,pass,land-drop,declare-attackers`. The export needs private PR #36.
