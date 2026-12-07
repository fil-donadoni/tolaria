# Reader labels, measured: prompt `judge-3` against `judge-2` (issue #11967, ADR 0187)

> **Measured at `9421e8fb6` (2026-12-07)**, the commit the positions were
> rendered at. Rome time throughout.
>
> - **Instrument:** `bun run verdicts:judge`, `claude-opus-5-5`, `--effort high`,
>   3 passes, prompt `judge-3`. Positions rendered once with `--build-only`
>   (132 exam Verdicts, 1 Indifferent, 0 that could not be built), split by
>   Decision Class, and asked the way `first-play-guidelines.md` asked them:
>   each class with an approved Play Guideline (`pass`, `cast`,
>   `declare-blockers`, `land-drop`) as its own run with `--guidance <its
text>`, so two arms, without and with the text; the other four classes as
>   one run with no guidance. The texts are the approved Guidelines of private
>   PR #3 at head `34434ea02`, the snapshot the synthetic run read. No Primer
>   was read.
> - **Runs:** 2026-12-07, one after another. List cost $20.49.
> - **Lock:** unchanged. The same 132 Verdicts as the `judge-2` readings.
> - **Comparator:** the `judge-2` figures of `first-play-guidelines.md`
>   (measured at `af141d670`). For the four classes with no Guideline, that
>   note quotes issue #11337's run with no guidance.
>
> Re-run before quoting any number here against a later lock or model.

## What changed in the text the model reads

Only the candidate labels changed (`convex/gre/ai/verdicts/readerLabel.ts`).
The board did not change, and neither did the system prompt or any Guideline.

- A modal cast or activation names its chosen modes in the card's own words,
  each with its targets.
- Seats are named "you" and "the opponent".
- Candidates that read the same are told apart by what differs (taps, mana,
  cost picks), and are shown once when nothing visible differs.

The positions were also rendered at the base commit and the labels compared,
position by position:

- 28 of the 132 positions read differently.
- 12 of those show fewer candidates, because twins whose only difference was a
  move key were merged.
- The base labels held 42 "Blade P1" / "Blade P2" names and 127 raw move keys.
  The new labels hold none of either.
- No `declare-blockers` label changed.

## Agreement with the player

Each cell counts answers: three per Verdict per arm.

| Decision Class    |   n | judge-2, no text | judge-3, no text | judge-2, with text | judge-3, with text | Labels changed |
| ----------------- | --: | ---------------- | ---------------- | ------------------ | ------------------ | -------------: |
| pass              |  29 | 75/87 (86.2%)    | 75/87 (86.2%)    | 84/87 (96.6%)      | 84/87 (96.6%)      |        6 of 30 |
| cast              |  29 | 74/87 (85.1%)    | 74/87 (85.1%)    | 78/87 (89.7%)      | 77/87 (88.5%)      |        3 of 29 |
| declare-blockers  |   7 | 17/21 (81.0%)    | 15/21 (71.4%)    | 20/21 (95.2%)      | 17/21 (81.0%)      |         0 of 7 |
| land-drop         |  33 | 89/99 (89.9%)    | 89/99 (89.9%)    | 95/99 (96.0%)      | 96/99 (97.0%)      |       10 of 33 |
| activate          |  10 | 27/30 (90.0%)    | 29/30 (96.7%)    | —                  | —                  |        3 of 10 |
| declare-attackers |  15 | 42/45 (93.3%)    | 43/45 (95.6%)    | —                  | —                  |        2 of 15 |
| optional-payment  |   3 | 9/9 (100%)       | 9/9 (100%)       | —                  | —                  |         0 of 3 |
| resolution-choice |   5 | 12/15 (80.0%)    | 15/15 (100%)     | —                  | —                  |         4 of 5 |
| **all, no text**  | 131 | 345/393 (87.8%)  | 349/393 (88.8%)  |                    |                    |                |

## How to read it

- **The change is within run-to-run variation overall.** With no text,
  agreement moved by 4 answers out of 393. The arm with a text moved by 3
  answers out of 294, the other way.
- **`declare-blockers` is the noise floor, not an effect.** None of its labels
  changed, yet its arm with no text fell from 17 to 15 and its arm with the
  text from 20 to 17. On 7 Verdicts, two or three answers is what two runs of
  the same text differ by.
- **The gains sit where the labels changed most.** `resolution-choice` (4 of 5
  positions relabelled) went from 12 to 15, and `activate` from 27 to 29. Both
  classes are too small to call this more than a direction.
- **The Guidelines keep their gain.** Each of the four texts still raises its
  class, by between 3 and 10 points. No text's approval rests on a figure that
  this change moved.

This measures the label change alone: no Guideline changed between the two
readings (issue #11967, "keep this separate from any Guideline change").
