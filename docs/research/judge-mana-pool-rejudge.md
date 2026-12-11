# Re-judging every answer given on a floating mana pool (issue #12382)

> **Dated:** 2026-12-11. The answers come from the fix at `723dac4d6` (PR
> #12384, prompt `judge-5`). The old answers came from prompt `judge-4` and
> earlier. The run directories are private and live on the owner's MacBook
> (`~/playbook-runs`). Every file this re-judging replaced is kept beside it
> as `*.judge4`. Only aggregates appear here.

**Question.** The Judge board wrote a floating mana pool as a count followed
by a colour, so one green mana read `mana pool 1G`. The model took that as the
mana cost {1}{G}, which is two mana. The owner found the error in the Amulet
round of issue #12192. How many answers already given rest on this misreading,
and does anything that was decided from them change?

**Verdict up front.** The damage is small. The model now reads the pool as
mana symbols. Under that rendering, **16 of 150** re-judged synthetic answers
changed their move (10.7%, model variance included). On the exam side, 1 of
15 no-guidance answers on the **5 of 178** Verdicts that have a pool was wrong
and is now right. No admitted class changes. The Amulet Deck Primer's measured
delta stays clearly positive: 27/30 against 3/30. Two hole-round positions
no longer rebuild, and their entries are dropped.

## What was re-judged

Each run was re-judged on the positions whose board carried a floating pool.
Each run used the exact texts it was first judged with, recovered from the
private repository's history by the sha256 of each text's body. The positions
were rebuilt with the fixed renderer, asked again, and spliced back. Every
other row and every other entry was left as it was.

| Run                                               | Pool positions | Answers that changed move          |
| ------------------------------------------------- | -------------- | ---------------------------------- |
| synthetic-1                                       | 19 of 1,400    | 0                                  |
| synthetic-1-v6 (the store's synthetic part)       | 19 of 1,400    | 1                                  |
| synthetic-1-pass-v2                               | 2 of 250       | 0                                  |
| synthetic-1-pass-v4                               | 2 of 250       | 0                                  |
| holes-12086                                       | 8 of 290       | 1 (6 rebuilt, 2 no longer rebuild) |
| Amulet round, with the Deck Primer (issue #12192) | 51 of 400      | 6                                  |
| Amulet round, without it                          | 51 of 400      | 8                                  |
| **Total**                                         | **152**        | **16 of 150 re-asked**             |

The re-asked positions are not a noise-free comparison. The same position
asked twice under the same prompt can change its answer. Part of the 16 is
therefore variance and not the fix. Of the two identical 1,400-position runs,
one answer changed in one and none in the other.

## The exam side and the Judge gate

The exam has 178 Verdicts, and 5 of them carry a floating pool: 2 cast, 1
activate, 1 land-drop and 1 optional-payment. Each was asked 3 times under
the old rendering and under the fixed one. Each time there were four arms:
no guidance, and the approved cast, land-drop and pass Guidelines.

| Arm         | judge-4 rendering | judge-5 rendering |
| ----------- | ----------------- | ----------------- |
| no guidance | 14/15             | 15/15             |
| cast        | 15/15             | 15/15             |
| land-drop   | 15/15             | 15/15             |
| pass        | 14/15             | 15/15             |

- **Admission.** No admitted class changes. A class needs at least 10
  Verdicts and a lead of at least 10 points over the Brain. One answer out of
  three passes over the whole cast class moves that class by about a point.
- **The Guidelines' measured deltas.** On the 2 cast positions, the cast and
  land-drop Guidelines showed +16.7 points. That lead came only from the
  baseline misreading the pool. Their delta over the whole class shrinks by
  the same single answer. No Guideline's keep/drop decision moves.

## The Playbook store

The store loaded last (`reading-12172`) was exported from
`synthetic-1-v6/entries.jsonl` together with the owner's and the `must`
tier's Verdicts. In that entries file, the 19 pool positions now carry their
re-lowered judge-5 entries. The other 1,381 entries are unchanged. The next
`playbook:export` and `playbook-service load --replace` (the load step of
issue #12192) will carry them.

Re-lowering a whole run on today's engine would also drop a few entries that
have nothing to do with the pool: 5 in synthetic-1 and 2 in holes-12086. Each
is refused with "candidate no longer enumerated on the rebuild", because the
engine changed since those runs. Those entries are kept as they were. Each
run's full re-lowered file sits beside its entries as
`entries.relowered.jsonl`, for whoever decides to refresh them.

## The Amulet Deck Primer (issue #12192)

The owner ruled 30 positions. They were drawn from the 45 of 400 where the
Deck Primer changes the model's answer.

|                 | Before the re-judging | After |
| --------------- | --------------------- | ----- |
| with the Primer | 29/30                 | 27/30 |
| without it      | 0/30                  | 3/30  |

The re-judging changed 4 of the 30:

- 2 changed answer in the arm without the Primer only.
- 1 swapped between the two arms.
- 1 became "pass" in both arms, against the owner's ruling.

The Primer is kept, at **+80 points**. Its header records the number
(tolaria-playbook PR #15).

## Not covered

- Restricted mana (`restrictedMana`) is not shown on the Judge
  board, before or after the fix (review of PR #12384). No answer in these
  runs involved it.
