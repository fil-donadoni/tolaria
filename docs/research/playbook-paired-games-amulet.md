# The Playbook in real games: paired with and without, on Amulet Titan (issue #12396)

> **Dated:** 2026-12-12, Rome. The games, the selection, the rendering, the
> judging and the report ran at `d5d5e488a` (PR #12441, the paired round's
> tooling). The Brain variant with the Playbook is `playbook-root-weight-1`;
> the shipped weight is 0 and did not move. The answers are prompt `judge-5`,
> model `claude-opus-5-5`, effort high, reading the approved Play Guidelines
> and the Amulet Titan Deck Primer. The store is the one of issue #12192. The
> run directory is private and lives on the owner's MacBook
> (`~/playbook-runs/paired-12396`). Only aggregates appear here.

**Question.** The Playbook was measured on exam positions, one decision at a
time. What does it do inside real games? How often does consulting it change
the move the Bot plays, and when it does, is the new move better?

**Verdict up front.**

- **The Playbook moves the pick on 363 of 1,352 decisions (26.8%).**
- **Where it moves the pick, the model holds the Playbook's move right on
  36%, the Bot's on 29%, and neither on 35%** (200 judged positions). It
  moves toward the right move a little more often than away from it, and one
  time in three it trades one wrong move for another.
- **It does not win more games.** Amulet won 9 of 29 without the Playbook and
  6 of 29 with it. Five pairs differ: four won only without, one only with.
  At this count the difference is not decisive; a gain is not there.
- **The pull does not follow likeness.** No decision had a store entry inside
  the separability epsilon, and the share of moved picks rises with the
  distance of the nearest entry.
- **The owner's sample was not ruled.** The owner deferred it on 2026-12-12:
  thirty rulings cannot change this reading, and the reading by likeness it
  would grade is what PRD issue #12502 sets out to replace. The sample is
  kept in the run directory.

## The round

- **Games.** `paired --focus mono-green-amulet-titan` planned 40 games
  against the Modern field, each on a fresh seed and each played twice from
  the same seed: once by the shipped Brain, once by the variant that consults
  the Playbook. 8 fell on the exam side of the split and were never played.
  Of the 32 played in both arms, 3 were killed at the 5,400-second limit in
  the with arm and 1 in the without arm; **29 were decided in both**.
- **Decisions.** In the with arm Amulet made 1,352 decisions in 29 games,
  46.6 a game. At each one the measurement also ran the same search without
  the pull, so a moved pick is the same position answered two ways.
- **Positions.** Of the 363 moved decisions, **200** were lowered to
  positions and judged. Not lowered: the two arms had already diverged to a
  different decision 80, twin candidates 34, a stack that cannot be lowered
  21, a single candidate 21, combat not captured 6, one lowering that threw.
- **A limit of the judged set.** 177 of the 200 were lowered past a field the
  scenario cannot yet carry (ADR 0189, PRD issue #11509), under an opt-in
  this measurement added. The model judged the board without that field, as
  it did for the store's entries. The fields met most often record how and by
  whom a spell was cast.

## What the Playbook answered

| Decision Class    | decisions | proposal          | hole          | proposal, no pull |
| ----------------- | --------- | ----------------- | ------------- | ----------------- |
| activate          | 115       | 107/115 (93.0%)   | 0/115 (0.0%)  | 8/115 (7.0%)      |
| cast              | 155       | 152/155 (98.1%)   | 0/155 (0.0%)  | 3/155 (1.9%)      |
| declare-attackers | 78        | 75/78 (96.2%)     | 0/78 (0.0%)   | 3/78 (3.8%)       |
| declare-blockers  | 40        | 38/40 (95.0%)     | 0/40 (0.0%)   | 2/40 (5.0%)       |
| land-drop         | 185       | 181/185 (97.8%)   | 2/185 (1.1%)  | 2/185 (1.1%)      |
| optional-payment  | 5         | 2/5 (40.0%)       | 0/5 (0.0%)    | 3/5 (60.0%)       |
| pass              | 521       | 452/521 (86.8%)   | 0/521 (0.0%)  | 69/521 (13.2%)    |
| resolution-choice | 247       | 174/247 (70.4%)   | 0/247 (0.0%)  | 73/247 (29.6%)    |
| targeting         | 6         | 4/6 (66.7%)       | 0/6 (0.0%)    | 2/6 (33.3%)       |
| **all**           | 1352      | 1185/1352 (87.6%) | 2/1352 (0.1%) | 165/1352 (12.2%)  |

It never answered nothing. The two holes are of the kind land-entry.

## How often it moves the pick

| Decision Class    | proposals | moved            | moved / all decisions |
| ----------------- | --------- | ---------------- | --------------------- |
| activate          | 107       | 44/107 (41.1%)   | 44/115 (38.3%)        |
| cast              | 152       | 56/152 (36.8%)   | 56/155 (36.1%)        |
| declare-attackers | 75        | 18/75 (24.0%)    | 18/78 (23.1%)         |
| declare-blockers  | 38        | 0/38 (0.0%)      | 0/40 (0.0%)           |
| land-drop         | 181       | 97/181 (53.6%)   | 97/185 (52.4%)        |
| optional-payment  | 2         | 0/2 (0.0%)       | 0/5 (0.0%)            |
| pass              | 452       | 58/452 (12.8%)   | 58/521 (11.1%)        |
| resolution-choice | 174       | 88/174 (50.6%)   | 88/247 (35.6%)        |
| targeting         | 4         | 2/4 (50.0%)      | 2/6 (33.3%)           |
| **all**           | 1185      | 363/1185 (30.6%) | 363/1352 (26.8%)      |

## The pull does not follow likeness

By the distance of the nearest entry (the bands are the proposals' fifths):

| distance    | proposals | moved          | mean pull |
| ----------- | --------- | -------------- | --------- |
| 0.0–90.0    | 237       | 67/237 (28.3%) | 0.199     |
| 90.0–140.0  | 231       | 66/231 (28.6%) | 0.153     |
| 140.0–189.0 | 241       | 71/241 (29.5%) | 0.134     |
| 189.0–254.0 | 238       | 78/238 (32.8%) | 0.124     |
| ≥ 254.0     | 238       | 81/238 (34.0%) | 0.113     |

- The nearest entry sat at a distance of 23 at the least, 176 at the median
  and 475 at the most. The separability epsilon is 14: **no decision of the
  1,185 had an entry the store would call the same position.**
- The pull falls slowly with distance and the share of moved picks rises. The
  pull is drawn from the confidence of the neighbours and the number of
  candidates; how far the neighbours are does not enter it. A far neighbour
  moves the pick as readily as a near one.

**The store is sparse where the games go.** A check on the store alone, taking
each of Amulet's entries and its nearest entry from another game: the distance
is 8 at the least, 22 at the tenth percentile, 101 at the median and 227 at
the ninetieth percentile; about one entry in a hundred has such a neighbour
inside the epsilon. Allowing a neighbour from the same game the median falls
to 28 — neighbours are near only when they are the same game a turn apart.
With 551 entries for the deck, a gap of that size is not one more rounds of
the same kind close: it comes from how positions are compared.

## Who is right where the pick moved

The Playbook's pick is the move played with the pull; the Bot's is the same
search's pick without it. Classes are the class of the Playbook's pick.

| Decision Class    | judged | playbook right | bot right      | neither right  |
| ----------------- | ------ | -------------- | -------------- | -------------- |
| activate          | 23     | 6/23 (26.1%)   | 3/23 (13.0%)   | 14/23 (60.9%)  |
| cast              | 44     | 22/44 (50.0%)  | 15/44 (34.1%)  | 7/44 (15.9%)   |
| declare-attackers | 14     | 2/14 (14.3%)   | 5/14 (35.7%)   | 7/14 (50.0%)   |
| land-drop         | 76     | 21/76 (27.6%)  | 19/76 (25.0%)  | 36/76 (47.4%)  |
| pass              | 41     | 21/41 (51.2%)  | 15/41 (36.6%)  | 5/41 (12.2%)   |
| resolution-choice | 1      | 0/1 (0.0%)     | 1/1 (100.0%)   | 0/1 (0.0%)     |
| targeting         | 1      | 0/1 (0.0%)     | 0/1 (0.0%)     | 1/1 (100.0%)   |
| **all**           | 200    | 72/200 (36.0%) | 58/200 (29.0%) | 70/200 (35.0%) |

- The two picks differ by construction, so "both right" is empty.
- The Playbook helps on cast and pass. It hurts on attacks. On land-drop and
  activate — where Amulet's games are decided — about half the time neither
  move is the right one.
- These are the model's judgements. The owner's column is empty (see the
  verdict above).

## Games won (reported, not decisive at this count)

| arm                  | Amulet wins  | 95% interval |
| -------------------- | ------------ | ------------ |
| without the Playbook | 9/29 (31.0%) | 17.3–49.2%   |
| with the Playbook    | 6/29 (20.7%) | 9.8–38.4%    |

24 pairs ended the same way in both arms. Of the 5 that differ, 4 were won
only without the Playbook and 1 only with it.

## Wall-clock per decision

| arm                                 | decisions | mean ms | median ms |
| ----------------------------------- | --------- | ------- | --------- |
| without the Playbook                | 1236      | 8006    | 4295      |
| with the Playbook (asking included) | 1352      | 11037   | 6026      |

The machine ran four games at once throughout, so the absolute times are
loaded; the measurement's own second search is counted in neither arm.

## What follows

- The freeze of PRD issue #11330 stands and the shipped weight stays 0.
- The entries are not the weak part: the model that wrote them is the same
  one whose answers the owner held right about 8.5 times in 10. What loses
  the value is the reading — one distance over every column, and a pull that
  ignores it.
- PRD issue #12502 measures a second reading, the **Playbook Policy**, fitted
  on the same entries. Tuning of the reading by likeness (the pull's curve,
  separability) is paused until that experiment's verdict.
