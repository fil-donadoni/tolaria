# Reader labels, measured: prompt `judge-3` against `judge-2` (issue #11967, ADR 0187)

> **Measured at three commits on 2026-12-07**, each the commit the positions
> were rendered at. Every class was read on the labels this change ships.
> Rome time throughout.
>
> - `cast` and `declare-blockers`: rendered at `9421e8fb6`. Their labels did
>   not change after that commit.
> - `pass`, `land-drop`, `activate`, `declare-attackers` and
>   `optional-payment`: rendered at `0deb2bea7`.
> - `resolution-choice`: rendered at `c73d1cb5e`.
> - **Instrument:** `bun run verdicts:judge`, `claude-opus-5-5`, `--effort high`,
>   3 passes, prompt `judge-3`.
> - **Positions:** rendered with `--build-only` (132 exam Verdicts,
>   1 Indifferent, 0 that could not be built), then split by Decision Class.
> - **How each class was asked:** the way `first-play-guidelines.md` asked
>   them.
>     - Each class with an approved Play Guideline (`pass`, `cast`,
>       `declare-blockers`, `land-drop`) ran on its own with
>       `--guidance <its text>`. That gives two arms, without and with the
>       text.
>     - The other four classes ran with no guidance.
>     - The texts are the approved Guidelines of private PR #3 at head
>       `34434ea02`, the snapshot the synthetic run read. No Primer was read.
> - **List cost:** $34.10 in all, including a first round on labels that were
>   later changed (§ The first round).
> - **Lock:** unchanged. The same 132 Verdicts as the `judge-2` readings.
> - **Comparator:** the `judge-2` figures of `first-play-guidelines.md`,
>   measured at `af141d670`. For the four classes with no Guideline, that note
>   quotes issue #11337's run with no guidance.
>
> Re-run before quoting any number here against a later lock or model.

## What changed in the text the model reads

Only the candidate labels changed (`convex/gre/ai/verdicts/readerLabel.ts`).
The board did not change, and neither did the system prompt or any Guideline.

- **Modes.** A modal cast or activation names its chosen modes in the card's
  own words, each with its targets.
- **Seats.** Seats are named "you" and "the opponent".
- **Attacks.** An attack names what each attacker attacks: "the opponent", or
  a planeswalker by name.
- **Choices.** A choice among options (a colour, an amount of energy, a mode)
  reads as the option's words. A choice among cards names the cards.
- **Same-named permanents.** A permanent that shares its name with another
  one on the battlefield carries its id, as in `Island [125]`. The model's
  board already prints that id, and the owner's review board shows it as a
  badge.
- **Same-reading candidates.** Candidates that read the same are told apart
  by what differs (taps, mana, cost picks). They are shown once when nothing a
  person can see differs, for example the same move with one of two
  identical-looking copies.

The positions were also rendered at the base commit and the labels compared,
position by position:

- 44 of the 132 positions read differently. 9 of them show fewer candidates,
  and none shows more.
- The base labels held 42 "Blade P1" / "Blade P2" names and 127 raw move keys.
  The new labels hold none of either.
- No `declare-blockers` and no `optional-payment` label changed.

## Agreement with the player

Each cell counts answers: three per Verdict per arm.

| Decision Class    |   n | judge-2, no text | judge-3, no text | judge-2, with text | judge-3, with text | Labels changed |
| ----------------- | --: | ---------------- | ---------------- | ------------------ | ------------------ | -------------: |
| pass              |  29 | 75/87 (86.2%)    | 75/87 (86.2%)    | 84/87 (96.6%)      | 83/87 (95.4%)      |        6 of 30 |
| cast              |  29 | 74/87 (85.1%)    | 74/87 (85.1%)    | 78/87 (89.7%)      | 77/87 (88.5%)      |        3 of 29 |
| declare-blockers  |   7 | 17/21 (81.0%)    | 15/21 (71.4%)    | 20/21 (95.2%)      | 17/21 (81.0%)      |         0 of 7 |
| land-drop         |  33 | 89/99 (89.9%)    | 91/99 (91.9%)    | 95/99 (96.0%)      | 96/99 (97.0%)      |       11 of 33 |
| activate          |  10 | 27/30 (90.0%)    | 27/30 (90.0%)    | —                  | —                  |        4 of 10 |
| declare-attackers |  15 | 42/45 (93.3%)    | 42/45 (93.3%)    | —                  | —                  |       15 of 15 |
| optional-payment  |   3 | 9/9 (100%)       | 9/9 (100%)       | —                  | —                  |         0 of 3 |
| resolution-choice |   5 | 12/15 (80.0%)    | 12/15 (80.0%)    | —                  | —                  |         5 of 5 |
| **all, no text**  | 131 | 345/393 (87.8%)  | 345/393 (87.8%)  |                    |                    |                |

## How to read it

- **The labels do not move agreement.** With no text, the total is the same
  345 of 393 answers. The arms with a text moved by 4 answers out of 294.
- **`declare-blockers` is the noise floor.** None of its labels changed, yet
  its arm with no text fell from 17 to 15, and its arm with the text from 20
  to 17. On 7 Verdicts, two or three answers is what two runs of the same text
  differ by.
- **The Guidelines keep their gain.** Each of the four texts still raises its
  class, by between 3 and 9 points. No Guideline's approval rests on a figure
  that this change moved.
- **One `resolution-choice` miss is now a disagreement on the merits.** In
  `v1-258f0f6`, Galvanic Discharge resolves against Harbinger of the Seas, and
  the player paid no energy. The first round rendered the options as
  `resolve choice (1 card)` and `… (card instance Plains)`, and folded three
  amounts into one candidate. Neither label said what was on offer. Now the
  model reads all four amounts and picks "Pay 2 {E}" on every pass, which
  kills the 2/2. That is a question for the Verdict, not for the labels.

## The first round

The first reading (rendered at `9421e8fb6`) used labels this change later
fixed:

- an attack named only its attackers;
- a choice's cards showed up as "card instance …";
- an option's id was read as a card's name;
- copies of one card could not be told apart.

That round's totals were close to the final ones:

- **No text, overall:** 349/393.
- **No text, by class:** `activate` 29/30, `declare-attackers` 43/45,
  `resolution-choice` 15/15, `land-drop` 89/99.
- **With the texts:** `pass` 84/87.

Where the two rounds differ (two to three answers per class), the difference
has the size of the run-to-run variation above.

This measures the label change alone: no Guideline changed between the
readings (issue #11967, "keep this separate from any Guideline change").
