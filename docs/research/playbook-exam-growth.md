# Growing the exam from the never-played exam-side games (issue #13801)

> **Dated:** 2026-12-24, Rome. Measured on Tolaria `e352400469` (branch of
> issue #13801). MacBook. Aggregates only: positions and rulings stay in the
> private run directory.

## Does a ruling on such a position enter the exam?

Yes, with nothing to add to `verdicts:exam`. A dry run read the real Verdict
Store, added pretend rulings on 20 rendered positions in memory, in the shape
`verdicts:submit` stores (explicit attestation, game id, decision number), and
let the exam step plan: all 20 came out in `examIds`, and no weight moved.
Nothing was written.

Two things stand between a played game and that door:

- **The sampler and the renderer refused the exam side.** Both now take it
  when asked (`PLAYBOOK_SYNTHETIC_SIDE=exam`, `PLAYBOOK_SYNTH_SIDE=exam`), and
  refuse a playbook-side game there. `plan` and `judge` still refuse the exam
  side, so no round's model sees it. Once a ruling is in the lock,
  `verdicts:judge` asks a model about it, as about any exam Verdict.
- **Nothing keeps a ruling sealed.** `verdicts:exam` puts every promotable
  Verdict the lock does not name on the one exam there is. The second, sealed exam
  agreed on 2026-12-24 needs a mark the lock carries before any ruling meant
  for it is submitted.

## What the games yield

14 of the 83 games were played, drawn by pool, at 100 iterations and at most
900 CPU seconds each. 12 ended; two long control and combo games hit the
limit. 20 positions were drawn from the 12, at most two a game: 8 where the
Bot activated, 8 where it cast, one each of `pass`, `land-drop`,
`declare-attackers` and `declare-blockers`. All 20 rebuilt. The owner's file
hides the Bot's move, and no model was asked.

## The exam already has 51 Verdicts waiting

The lock was last widened on 2026-12-07. The same dry run, with no ruling
added, names 51 Verdicts the owner has given since, from 10 games.

| Class of the right move | On the exam by rule today | Waiting |
| --- | --- | --- |
| `activate` | 12 | 7 |
| `cast` | 30 | 7 |
| `pass` | 41 | 12 |
| `land-drop` | 30 | 11 |
| `declare-attackers` | 21 | 7 |
| `declare-blockers` | 10 | 2 |
| other | 15 | 5 |

The step would also drop 7 retired Verdicts, correct 8 and regrade 4, so the
exam changes under every number read on it so far.

## How many rulings make a class worth reading

From the rows of issue #14280 (177 Verdicts, five seeds, three fits): the
spread of the paired difference between an arm and the Bot alone, and the
smallest difference seen four times in five (80% power, 95% interval).

| Class | Verdicts | Smallest effect today | At 50 | For 10 points |
| --- | --- | --- | --- | --- |
| `activate` | 15 | 20 points | 11 points | 62 |
| `cast` | 34 | 24 points | 20 points | 195 |
| `pass` | 48 | 14 points | 14 points | 96 |
| `land-drop` | 38 | 17 points | 15 points | 115 |
| `declare-attackers` | 22 | 20 points | 14 points | 92 |
| whole exam | 177 | 8 points | | 111 |

This is for a strong change (the Policy's confidence in the final score). A
weak one moves fewer picks, so its spread is smaller: 2.9 points on the whole
exam, 4 on 50 `activate`. `declare-blockers` cannot be estimated: no arm
changed a pick on its 10 Verdicts. The spread of `activate` itself rests on 15
Verdicts.

So **about 50 a class shows a large effect, not a small one**, and `cast`
needs far more than 50 for 10 points.

Ruling only where two versions differ saves about half the work: the strong
arm changed at least one pick on 51% of the Verdicts, the weak one on 43%.
