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
  for it is submitted. (Added the same day:
  `bun run verdicts:seal`, which sealed the 51 below.)

## What the games yield

14 of the 83 games were played, drawn by pool, at 100 iterations and at most
900 CPU seconds each. 12 ended; two long control and combo games hit the
limit. 20 positions were drawn from the 12, at most two a game: 8 where the
Bot activated, 8 where it cast, one each of `pass`, `land-drop`,
`declare-attackers` and `declare-blockers`. All 20 rebuilt. The owner's file
hides the Bot's move, and no model was asked.

## What the owner's rulings yielded

The owner ruled two files blind, 33 positions, every one of them usable. The
first took at most 11 minutes for 20, the second at most 8 for 13: **about half
a minute a ruling**. The dry run with the 20 real rulings of the first file put
all 20 in `examIds`.

| Drawn where the Bot | Positions | The owner's right move |
| --- | --- | --- |
| activated, any phase | 8 | `activate` 1, `pass` 7 |
| cast | 8 | `cast` 2, `pass` 4, `land-drop` 2 |
| anything else | 4 | the class drawn, 4 of 4 |
| activated, in the phases below | 13 | `activate` 4, `pass` 6, `cast` 2, `land-drop` 1 |

**The Bot's move does not aim at a class.** A Verdict's class is that of the
right move, and where the Bot activates, passing is usually right. The breadth
round says the same on the Playbook side, with the model as judge: 51 of 284
(18%).

**The phase does, a little.** On that round, an activation in the Bot's own
main phase, at an end step or in the opponent's declare-blockers step was right
39 times in 107 (36%). The second file was drawn by that rule: 4 of 13. The
rule was read on the Playbook side alone, so no model saw an exam position.

**The supply is the limit, not the owner's time.** The 12 games held 19 such
positions, 13 once near-copies (same game and turn) were left out. At one in
three, `activate` goes from 15 to 50 with the 7 waiting Verdicts below and
about 85 more rulings, some 45 minutes; the 69 games not played yet should
hold roughly that many positions, for two to three hours of the MacBook.

**Two of the first 20 had several right moves.** The review file takes one, so
the others went in the note. A stored Verdict can name them all.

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

## The Sealed Exam on its first day

The 33 rulings were submitted on 2026-12-24 and sealed after the 51: 84
Verdicts, none on today's exam. The two positions with several right moves
carry them all.

| Class of the right move | Waiting, now sealed | Ruled here | Sealed |
| --- | --- | --- | --- |
| `pass` | 12 | 18 | 30 |
| `land-drop` | 11 | 4 | 15 |
| `activate` | 7 | 5 | 12 |
| `cast` | 7 | 4 | 11 |
| `declare-attackers` | 7 | 1 | 8 |
| `declare-blockers` | 2 | 1 | 3 |
| other | 5 | 0 | 5 |

## The 69 other games and the third file (2026-12-25)

> Measured on Tolaria `a93faab55c`, same MacBook, 100 iterations.

The 69 games left were played: 52 ended within 900 CPU seconds, the other 17
within 3600. **The limit was the only thing losing games**, and it lost the long
ones, so a round that keeps 900 seconds samples short games.

With the 12 earlier ones they hold 206 positions the phase rule accepts, from 46
games, once the turns already ruled are left out. The third file took 30, one a
game. The owner's right move was `activate` 15 times, `pass` 10, `land-drop` 5:
one in two, against 4 in 13 in the second file and 36% on the Playbook side.

**One ruling was left out.** The owner's best move, a pair of cards to discard,
was not among the offered moves: the enumerator names one pair for a cost that
discards two. All 115 positions of these games with such a cost offer a single
pair. The other 29 were submitted and sealed: 113 Verdicts.

| Class of the right move | Sealed before | Third file | Sealed |
| --- | --- | --- | --- |
| `pass` | 30 | 10 | 40 |
| `activate` | 12 | 14 | 26 |
| `land-drop` | 15 | 5 | 20 |
| `cast` | 11 | 0 | 11 |
| `declare-attackers` | 8 | 0 | 8 |
| `declare-blockers` | 3 | 0 | 3 |
| other | 5 | 0 | 5 |

## The fourth and fifth files (2026-12-25)

> Rulings read on Tolaria `3ef3743178`.

Two files of 30 from the same games. The fourth follows the phase rule again,
one position a game. The fifth asks for a `cast` in the same way: the Bot cast
in its own main phase, with no land left to play. That rule, too, was read on
the Playbook side alone.

| File | Aimed at | The owner's right move |
| --- | --- | --- |
| fourth | `activate` | `activate` 14, `pass` 13, `land-drop` 2, `cast` 1 |
| fifth | `cast` | `cast` 20, `pass` 9, `activate` 1 |

**A cast is easier to aim at than an activation**: two in three, against one in
two. All 60 were submitted and sealed, three of them with several right moves:
173 Verdicts.

| Class of the right move | Sealed before | These two files | Sealed |
| --- | --- | --- | --- |
| `pass` | 40 | 22 | 62 |
| `activate` | 26 | 15 | 41 |
| `cast` | 11 | 21 | 32 |
| `land-drop` | 20 | 2 | 22 |
| `declare-attackers` | 8 | 0 | 8 |
| `declare-blockers` | 3 | 0 | 3 |
| other | 5 | 0 | 5 |

## The last file (2026-12-25)

> Rulings read on Tolaria `57e854aee9`.

Forty positions from 39 games: 25 by the `cast` rule, 15 by the `activate` rule.
Positions whose cost discards two cards were left out before the draw (issue
#14603).

| Aimed at | Ruled | The owner's right move |
| --- | --- | --- |
| `cast` | 24 | `cast` 20, `pass` 4 |
| `activate` | 15 | `pass` 8, `activate` 3, `cast` 2, `land-drop` 2 |

**One ruling was left out.** The board was rebuilt wrong: the saved position
does not keep the order in which permanents entered, and two continuous effects
applied in the wrong order (issue #14687). Reversing that order changes no other
position of the six files.

**The aim at `activate` missed this time**: 3 in 15, against one in two in the
third and fourth files. The other 39 were submitted and sealed, two of them with
several right moves: 212 Verdicts.

| Class of the right move | Sealed before | Last file | Sealed |
| --- | --- | --- | --- |
| `pass` | 62 | 12 | 74 |
| `cast` | 32 | 22 | 54 |
| `activate` | 41 | 3 | 44 |
| `land-drop` | 22 | 2 | 24 |
| `declare-attackers` | 8 | 0 | 8 |
| `declare-blockers` | 3 | 0 | 3 |
| other | 5 | 0 | 5 |

The growth stops here. `cast` passed 50 and `activate` stopped at 44, six short.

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
