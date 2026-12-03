# The first Play Guidelines, measured with and without each text (issue #11343, ADR 0187 Decision 6)

> **Measured at `af141d670` (2026-12-03)**, Rome time throughout.
>
> - **Instrument:** `bun run verdicts:judge`, `claude-opus-5-5`, `--effort high`,
>   3 passes, prompt `judge-2`. Positions rendered once with `--build-only`
>   at `af141d670` (132 exam Verdicts, 0 that could not be built), then split by
>   Decision Class. Each Guideline was asked with `--positions <its class>`
>   `--guidance <its text>`, so each run has two arms, without the text and
>   with it, on that class only. The model read the text's body, not its
>   header.
> - **Runs:** 2026-12-03, 12:13–12:27 for four classes; `land-drop` was
>   re-run and finished at 14:46. List cost $20.68 over the five runs kept,
>   plus $4.76 for a first `land-drop` run that is discarded: 36 of its 198
>   answers failed when the `claude` CLI's login changed mid-run.
> - **Lock:** unchanged since the corrected exam of issue #11337
>   (`owner-model-disagreement-review.md`). The Brain's figures below are that
>   note's (at `bbf165bd7`) and were not read again.
>
> Re-run before quoting any number here against a later lock or model.

## What was drafted, and from what

The owner won 6 of the 31 disagreements in the review of issue #11337. They
fall in five Decision Classes, and each class got one Guideline, written from
its positions and in a player's words. The texts live in the private
repository (`tolaria-playbook/guidelines/<class>.md`, private PR #3). Per
`docs/guides/playbook-repo.md` § What never crosses back, this note quotes one
example sentence per class and nothing more.

| Decision Class    | Motivated by           | Example sentence                                                                                   |
| ----------------- | ---------------------- | -------------------------------------------------------------------------------------------------- |
| pass              | `12d1b4ad`, `23368e5a` | "Mana left over is not a loss."                                                                    |
| cast              | `ffa13894`             | "Spending all your mana is not the goal."                                                          |
| declare-attackers | `7bf231a2`             | "Feeding their engine costs more than the damage you deal."                                        |
| declare-blockers  | `1f65cee3`             | "Block the attack you can see, plus the tricks that are likely, not every trick that is possible." |
| land-drop         | `aa588776`             | "Choose the land with the next few turns in mind, not only this one."                              |

No Guideline was drafted for `activate`, `optional-payment` or
`resolution-choice`: the owner won no position there.

## Tuned and measured on the same positions

Each text was measured on its whole class, so the Verdicts it was written
from are among the positions that measure it. The table therefore gives two
deltas. The first is the delta on the whole class. The second leaves out the
Verdicts named under "Motivated by" above; it is the only one that was not
tuned.

| Decision Class    |   n | Without the text | With the text | Δ in class | Δ without the motivating Verdicts |
| ----------------- | --: | ---------------- | ------------- | ---------: | --------------------------------: |
| pass              |  29 | 75/87 (86.2%)    | 84/87 (96.6%) |  +10.3 pts |              +3.7 (75/81 → 78/81) |
| cast              |  29 | 74/87 (85.1%)    | 78/87 (89.7%) |   +4.6 pts |              +3.6 (74/84 → 77/84) |
| declare-attackers |  15 | 42/45 (93.3%)    | 45/45 (100%)  |   +6.7 pts |                 0 (42/42 → 42/42) |
| declare-blockers  |   7 | 17/21 (81.0%)    | 20/21 (95.2%) |  +14.3 pts |              +5.6 (17/18 → 18/18) |
| land-drop         |  33 | 89/99 (89.9%)    | 95/99 (96.0%) |   +6.1 pts |              +3.1 (89/96 → 92/96) |

n counts Verdicts and each Verdict is asked three times per arm, so a cell
counts answers. (`pass` has 30 positions, one of them Indifferent and left
out.)

How to read it:

- On the motivating Verdicts the model went from 0 of 3 answers to between
  1 and 3 of 3 with the text: from 0/18 to 15/18 over the six positions. That
  part is the text repeating what it was written from.
- Without them, the gain is three or four answers per class, about one
  Verdict's three passes. That is close to the run-to-run variation of the
  model on one position, so it is a weak positive and not proof.
- Per Verdict, without the motivating ones: in `pass` three positions moved up
  and none down. In `cast` three moved up and two down. In `land-drop` one
  position that motivated nothing went from 0/3 to 3/3, and two went down by
  one answer. In `declare-blockers` the gain is one answer on one position.

## Kept and not kept

The owner approved the texts on 2026-12-03, in the session that measured
them. The approval is recorded in each file's header (`status: approved`,
`approvedBy: owner`) and lands with private PR #3.

- **Kept:** `pass`, `cast`, `declare-blockers`, `land-drop`. Each raises
  agreement in its class, and still does without the Verdicts it was written
  from.
- **Not kept: `declare-attackers`.** Its whole gain is the one Verdict it was
  written from. On the other 14 the model already agreed on every answer
  without it, so this exam cannot show that it helps, nor that it hurts.
  At the owner's decision it stays in the private repository as
  `status: draft`, which the model never reads. It is to be measured again
  once the exam holds declare-attackers Verdicts the model misses without it,
  other than `7bf231a2`.

## Synthetic Verdict admission under the Judge gate's rule

The rule (`docs/guides/verdicts-judge.md` § Admission rule) is n ≥ 10 exam
Verdicts in the class, with the model ahead of the Brain's seed-averaged
agreement by at least 10 points, and only beside a `must`-tier reading of at
least 90%. The model column below is the arm the class would use: with the
kept text where there is one, and without guidance elsewhere (that figure
comes from issue #11337's fresh run on the corrected exam). The Brain's
figures are from that note.

| Decision Class    |   n | Model             | Brain |    Margin | Under the rule                  |
| ----------------- | --: | ----------------- | ----: | --------: | ------------------------------- |
| activate          |  10 | 90.0% (no text)   | 54.0% | +36.0 pts | admitted                        |
| cast              |  29 | 89.7% (with text) | 54.5% | +35.2 pts | admitted                        |
| declare-attackers |  15 | 93.3% (no text)   | 62.7% | +30.6 pts | admitted                        |
| land-drop         |  33 | 96.0% (with text) | 43.6% | +52.4 pts | admitted                        |
| pass              |  29 | 96.6% (with text) | 58.6% | +38.0 pts | admitted                        |
| declare-blockers  |   7 | 95.2% (with text) | 42.9% | +52.3 pts | closed: too few player Verdicts |
| optional-payment  |   3 | 100% (no text)    | 66.7% | +33.3 pts | closed: too few player Verdicts |
| resolution-choice |   5 | 80.0% (no text)   | 24.0% | +56.0 pts | closed: too few player Verdicts |

The five classes admitted here were already admitted without guidance
(issue #11337), so the Guidelines change no class's admission. They widen
margins that were already more than 10 points. Every margin is at least
20 points, more than any drift of the Brain since `bbf165bd7` could plausibly
close. The `must` floor was not read again here: this ticket changes no Bot
code and no lock. Whether to admit Synthetic Verdicts for these classes is
the admission ticket's decision, not this note's.

## What this changes

- The model now has four approved Play Guidelines to read before it judges
  `pass`, `cast`, `declare-blockers` and `land-drop`. In production it reads
  them only once the slice that wires guidance into the Judge reads
  `status: approved` texts.
- The private `guidelines/README.md` now asks every header to name the
  Verdicts that motivated the text (`motivatedBy`), and to give both deltas
  in `measuredDelta`.
- Before a future Guideline can show more than a weak positive, the exam
  needs positions the model misses that were not used to write the text.
  Every review of disagreements produces such material, and the same command
  re-measures a text in a few minutes for a few dollars.
