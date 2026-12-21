# A wider Guideline set (v7), measured again: why more strategy text did not help (issue #13675)

> **Measured at `24cff3574` (2026-12-20)**, the commit the positions were
> rendered at; runs on
> 2026-12-20 and 2026-12-21, Rome time throughout.
>
> - **Instrument:** `bun run verdicts:judge`, `claude-opus-5-5`, `--effort high`,
>   prompt `judge-5`, `--positions` the same rendered file for every run (177
>   exam Verdicts, 1 Indifferent left out). Every position reads the whole set
>   of a [guidance text](../guides/verdicts-judge.md#g-guidance-text) arm, every
>   class at once, as in issue #13542's measurement.
> - **Passes:** none 18, v6 9, v6 + filler 9, v7c 9; v7 and v7b 3 each (issue
>   #13542's runs).
> - **Wider exam:** the owner's 60 rulings of the breadth round (issue #13542:
>   30 class positions, 30 opening hands), judged through `playbook:synthetic
>   judge` (each position reads the Guideline of every class its candidates
>   span), 3 passes per arm.
>
> Re-run before quoting any number here against a later lock or model.

## What was measured

| Arm      | What the model reads                                                                                              |
| -------- | ----------------------------------------------------------------------------------------------------------------- |
| none     | no text                                                                                                           |
| v6       | the approved set: pass, cast, land-drop, declare-blockers (5 KB)                                                  |
| v6 + pad | v6 plus 23 KB of neutral rules reference (the turn-structure rules), to the length of v7c, with no strategy in it |
| v7       | the wider draft of issue #13542 (28 KB): v6 rewritten wider, plus activate and declare-attackers                  |
| v7b      | v7 with land-drop and declare-attackers corrected after its first losses                                          |
| v7c      | v7b with two more lines corrected after reading the losses below                                                  |

## Agreement per Decision Class, exam side

Mean over passes; in brackets the lowest and highest pass.

| Class             |   n | none          | v6            | v6 + pad       | v7            | v7b           | v7c           |
| ----------------- | --: | ------------- | ------------- | -------------- | ------------- | ------------- | ------------- |
| activate          |  15 | 76.3 (67–87)  | 81.5 (67–93)  | 83.7 (73–93)   | 77.8 (67–93)  | 80.0 (80–80)  | 81.5 (73–93)  |
| cast              |  34 | 83.5 (76–88)  | 81.0 (76–85)  | 80.1 (74–85)   | 83.3 (82–85)  | 79.4 (76–82)  | 79.4 (74–85)  |
| declare-attackers |  22 | 90.2 (82–95)  | 88.9 (82–95)  | 91.4 (82–100)  | 84.8 (82–86)  | 90.9 (86–95)  | 89.9 (82–95)  |
| declare-blockers  |  10 | 83.9 (70–100) | 88.9 (80–90)  | 88.9 (80–100)  | 90.0 (90–90)  | 90.0 (90–90)  | 85.6 (70–90)  |
| land-drop         |  38 | 89.5 (87–92)  | 90.9 (87–95)  | 88.3 (79–92)   | 86.8 (82–89)  | 88.6 (84–92)  | 91.5 (87–97)  |
| pass              |  48 | 76.9 (73–79)  | 87.5 (83–92)  | 88.0 (85–90)   | 85.4 (83–88)  | 85.4 (83–88)  | 85.4 (81–88)  |
| resolution-choice |   7 | 57.9 (57–71)  | 60.3 (57–71)  | 60.3 (57–71)   | 57.1 (57–57)  | 66.7 (57–71)  | 60.3 (57–71)  |
| **all**           | 177 | 82.5 (80–85)  | 85.9 (82–89)  | 85.8 (84–88)   | 84.0 (83–85)  | 84.9 (84–86)  | 85.1 (83–87)  |

Against v6, in answers per pass (177 asked): none −6.0, v6 + pad −0.2, v7
−3.3, v7c −1.4.

**The noise floor.** The 18 passes of the no-text arm, split at random into
two groups of 9 (3,000 splits), differ by 0.7 answers per pass at the median
and 2.2 at the 95th percentile: that is what two arms reading the same text
look like. Three passes per arm (issue #13542's measurement) put the 95th
percentile at 3.3.

## The owner's rulings as a wider exam

| Positions                          |   n | none | v6   | v7b  | v7c  |
| ---------------------------------- | --: | ---- | ---- | ---- | ---- |
| class positions (activate 16, …)   |  30 | 86.7 | 87.8 | 86.7 | 82.2 |
| opening hands (mulligan)           |  30 | 78.9 | 78.9 | 82.2 | 75.6 |

v7b and v7c carry the same mulligan text and differ by 6.6 points on the
hands: 30 positions over 3 passes do not separate arms a few points apart.
57 of the 60 rulings say the model was right, and the class positions were
judged with v6 in the first place, so this exam leans towards v6 by
construction.

## Reading it

- **Text mass costs nothing.** v6 with 23 KB of neutral text reads like v6
  (−0.2 answers per pass, inside the noise). The model reads a 28 KB prompt
  without losing its way.
- **v7's loss came from two lines, not from its breadth.** Per position,
  pooling the three v7 variants (9 passes) against v6 (3 passes), only two
  Verdicts lost beyond the noise, both to a line that contradicted a rule v6
  had tuned: a land-drop line that kept the fetch land in hand, and an
  activate line that made the model float a dying source's mana as a move of
  its own instead of activating what that mana pays for. With both corrected
  (v7c) those two Verdicts rose from 0/3 to 5/9 (land-drop) and 8/9 (activate), and the gap to v6
  fell to −1.4 answers per pass, inside the noise.
- **What remains of v7c's gap points one way.** Three of its additions are
  exceptions to rules v6 tuned on a ruled case (unused mana as a cost when
  pressing; a free permanent played as early as possible; the fetch). On the
  positions v7c still loses, the model's reasoning cites the exception.
  Each such position is inside the noise on its own.
- **Most of the exam is already won without any text.** 123 of the 177
  positions are answered right in every pass with no text. Of the rest, 8
  move reliably with a text (7 of them with v6), 8 are wrong under every
  text, and 38 are coin-flips the model answers both ways. General strategy,
  restated from the published teaching the model was trained on, has
  nothing left to fix: v6's gain (+6.0 answers per pass, almost all in
  `pass`) comes from lines written from the owner's rulings, where this
  player and the model choose differently.
- **The 8 hard positions are not a strategy gap.** Two energy payments
  (Galvanic Discharge, "pay none" on a 2/2) look like wrong Verdicts, and the
  rendered board does not show the player's energy count (issue #13789);
  one is a missed land drop; two need a deck's plan (Indomitable
  Creativity, Goryo's); three are close sequencing calls.

## Decided

- The approved v6 set lands on the private repository's `main`; the v7c set
  is kept there as draft material the model never reads (private PR #23).
  A line from it enters an approved Guideline only when an owner-ruled
  position supports it.
- The 38 coin-flips and the 8 hard positions go to the owner's disagreement
  review (`verdicts-judge.md` § Review the disagreements); the rulings are
  material for tie-break lines, the method v6 came from.
- Deck knowledge is the one direction left that the model may not already
  hold: Deck Primers built from real sources on the Amulet Titan method
  (issue #11987), for Indomitable Creativity (issue #13794) and Goryo's
  (issue #13795). The Primers of issue #11720, written from the model's own
  knowledge, were negative as a set (`deck-primers-pooled-arm.md`).
