# The Playbook Policy on the exam (issue #12508, PRD issue #12502)

> **Dated:** 2026-12-21, Rome. Store: the one the breadth round leaves
> (`docs/research/playbook-breadth-round.md`), 5,840 entries, exported at
> `6c1c2f1ea`, catalogue `2ae8c7b155521166`. Deck fingerprints and the exam
> file exported at the same commit, so every vector is read under one
> catalogue. Experiment code: private repository at `a1e5107`, LightGBM
> 4.7.0, settings fixed in `policy/cv.py`. The run directories are private
> and live on the owner's MacBook (`~/playbook-runs/policy-13542`,
> `~/playbook-runs/exam-12508`). Only aggregates appear here.

**Question.** PRD issue #12502: does a ranking model fitted on the
Playbook's entries (the **Playbook Policy**) pick the owner's move on at
least 10 points more of the 177 exam Verdicts than the Brain alone?

**Verdict up front: PASS, declared by the owner on 2026-12-21.** On the 177
exam Verdicts the Playbook Policy picks the owner's move on 115 (65.0%), the
Brain alone on 81 (45.8%, strict): **+19.2 points**, paired (+53/−19),
against a threshold of +10. The Playbook read by likeness picks it on 70
(39.5%), the judge on 152 (85.9%). The consequence PRD issue #12502 states:
the design interview for the integration PRD opens (§ 7).

## 1. The fit read on the exam, chosen before the exam was read

Owner ruling of 2026-12-19, posted on issue #12508 before any exam file
existed: deck identity `none`, **without** the `must` tier. Reason: without
the tier reads higher in cross-validation on every reading since
issue #12505, and identity adds nothing measurable (§ 3). The Capability
family stays on, as in the shipped vector (§ 4).

Read again on this store before the exam was exported, the choice holds:
without the `must` tier is higher on all 5 seeds (67.7% against 67.1%, mean).
The fit is fixed in the private code (`CHOSEN` in `policy/exam.py`), never a
flag, and read the exam once, with seed 12505.

## 2. The paired reading on the exam

One command in the private repository (`python -m policy.exam`), run once
on the morning of 2026-12-21 (Rome), seed 12505. The chosen fit, on the whole store side
(4,418 entries: synthetic and owner; the `must` tier left out), read on the
exam file `playbook:exam-export` wrote against the same store: 178 exam
Verdicts, one Indifferent refused, n = 177. The Brain alone at 400
iterations × 5 seeds under the shipped weights; likeness = the store's first
proposal with no search behind it, the store's curve named; the judge =
`verdicts:judge`, prompt `judge-5`, `claude-opus-5-5`, Play Guidelines v6,
three passes (the v6 arm measured before the breadth round,
`docs/research/playbook-breadth-round.md` § Guidelines v6 against the
widened draft), a Verdict right when a majority of its passes are.

| on the 177 exam Verdicts | agreement with the owner |
| --- | --- |
| **Playbook Policy** | **65.0% (115/177)**, 23 tied |
| Brain alone, strict (every seed right) | 45.8% (81/177) |
| Brain alone, over the seeds | 51.9% (459/885) |
| Playbook read by likeness | 39.5% (70/177), answered 172 |
| judge, majority of passes | 85.9% (152/177) |
| judge, over the passes | 86.1% (457/531) |

Paired, the same Verdicts (`+g/−l`: the Policy right and the other wrong,
and the reverse):

| | points | `+g/−l` | both right | neither |
| --- | --- | --- | --- | --- |
| Policy − Brain alone, strict | **+19.2** | +53/−19 | 62 | 43 |
| Policy − likeness | +25.4 | +66/−21 | 49 | 41 |
| Policy − judge, majority | −20.9 | +10/−47 | 105 | 15 |

The Policy and the Brain differ on 72 Verdicts, 53 to the Policy and 19 to
the Brain. On 73 the Policy picks a move no seed of the Brain picked.

Per Decision Class (indicative: every class is under 50 Verdicts):

| Decision Class | Verdicts | Policy | Brain, strict | likeness | judge |
| --- | --- | --- | --- | --- | --- |
| pass | 48 | 81.2% | 54.2% | 45.8% | 85.4% |
| land-drop | 38 | 71.1% | 44.7% | 34.2% | 92.1% |
| cast | 34 | 61.8% | 44.1% | 26.5% | 79.4% |
| declare-attackers | 22 | 72.7% | 59.1% | 36.4% | 90.9% |
| activate | 15 | 26.7% | 40.0% | 46.7% | 86.7% |
| declare-blockers | 10 | 40.0% | 30.0% | 40.0% | 90.0% |
| resolution-choice | 7 | 28.6% | 14.3% | 71.4% | 57.1% |
| optional-payment | 3 | 66.7% | 0.0% | 66.7% | 100.0% |

The gain sits where cross-validation put it (pass, land-drop, the
attack); `activate` reads below the Brain here as it does on the store (§ 3).

**Ties.** 23 Verdicts have several candidates on the top score (all 10
`declare-blockers`: their candidates share one vector), each broken by a
draw seeded by the seed and the entry's id, never chosen. Counted all wrong,
the worst case, the Policy would read at least 92/177, +6.2 over the Brain;
the pass rests in part on these draws, which fall among candidates the
vector cannot tell apart.

## 3. Three deck-identity variants, with and without the `must` tier

Cross-validated over the store's games, 5 folds by game, decks weighted
equal; read: 4,355 decisions from 1,811 games (synthetic source only; the
1,422 `must`-tier and 63 owner entries are fitted on, never read). Five seeds
(12505, 1–4): mean, range in brackets.

| fit | `none` | `plan` | `fingerprint` | Bot's own pick |
| --- | --- | --- | --- | --- |
| with the `must` tier | 67.1% (66.5–67.5) | 66.9% (66.5–67.3) | 67.3% (66.8–67.8) | 50.4% |
| without | **67.7% (67.4–67.9)** | 67.9% (67.5–68.2) | 67.6% (67.1–68.3) | 50.4% |

Paired differences, points on the same decisions:

| fit | `plan` − `none` | `fingerprint` − `none` | `fingerprint` − `plan` |
| --- | --- | --- | --- |
| with the `must` tier | −0.2 (−1.0…+0.8) | +0.2 (−0.1…+0.7) | +0.5 (−0.4…+1.0) |
| without | +0.3 (−0.1…+0.8) | 0.0 (−0.5…+0.9) | −0.3 (−0.8…+0.1) |

No variant separates from the others beyond the seed range. The chosen fit
per Decision Class (without the tier, `none`, mean of 5 seeds):

| Decision Class | decisions | Policy | Bot's own pick |
| --- | --- | --- | --- |
| mulligan | 1,153 | 51.5% | 34.6% |
| pass | 1,125 | 89.3% | 42.8% |
| land-drop | 816 | 75.3% | 66.2% |
| cast | 546 | 53.4% | 58.1% |
| declare-attackers | 524 | 79.0% | 68.5% |
| activate | 191 | 14.8% | 51.8% |

## 4. The Capability family on and off (issue #13348)

| fit | on | off | off − on |
| --- | --- | --- | --- |
| with the `must` tier | 67.1% | 67.3% | +0.2 (−0.6…+0.5) |
| without | 67.7% | 67.6% | −0.1 (−0.3…+0.8) |

Switching the derived Capability columns off changes nothing measurable, as
on the store before the breadth round.

## 5. The learning curve

The same cross-validated fit on a nested quarter, half and whole of the
store's games, every size read on the same 4,355 decisions.

| store side | games | with the `must` tier | without |
| --- | --- | --- | --- |
| 25% | 453 | 62.2% | 63.9% |
| 50% | 906 | 65.1% | 65.7% |
| 100% | 1,811 | 67.1% | 67.7% |
| 50% − 25% | | +2.9 (+2.2…+3.3) | +1.8 (+1.1…+2.4) |
| 100% − 50% | | +2.0 (+1.0…+2.4) | +2.0 (+1.6…+2.4) |

**Still rising at 100%**: doubling the store gave two points, and the step
from half to whole is as large as before. More entries would help.

## 6. Leave one deck out

One fit per deck on every other deck, read on that deck's decisions, pooled
over all decks; beside it the same decisions read by the cross-validated fit,
which saw the deck in its other games.

| fit | deck left out | deck seen | left out − seen |
| --- | --- | --- | --- |
| with the `must` tier | 65.2% | 67.1% | −1.8 (−2.7…−1.3) |
| without | 66.3% | 67.7% | −1.3 (−1.8…−0.4) |

A deck the fit never saw loses one to two points: most of what is learned
carries across decks.

## 7. The outcome

**Declared by the owner on 2026-12-21: pass.** Against the threshold stated
before any number was read (PRD issue #12502: pass at 10 points or more over
the Brain alone, paired, on the 177), the reading is +19.2.

**Consequence, as PRD issue #12502 lists it:** a design interview for the
integration PRD opens — how the Brain reads a Playbook Policy at the root,
and where it runs (in the browser, where it becomes public, or behind the
service). The shipped Playbook weight stays 0 until that PRD says otherwise;
nothing the Bot ships changed here. The second attempt the PRD keeps for a
"not shown" is not spent.

The learning curve (§ 5) still rises at 100%: the store growing is expected
to raise the Policy further.

## 8. What this reading does not show

- **The exam is not independent of the judge** (as in
  `docs/research/playbook-first-reading.md` § 7): Play Guidelines v6 were
  revised on exam disagreements, so the judge's column overstates what a
  synthetic store can reach.
- **The store's labels are the judge's.** The Policy learns the judge's
  answers; cross-validation measures agreement with the judge, the exam
  agreement with the owner.
- **One fit, one seed on the exam.** The cross-validated tables give the
  seed noise (about ±0.5 points on 4,355 decisions); on 177 Verdicts a paired
  difference resolves about 8 points either way (PRD issue #12502).
