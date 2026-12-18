# How many Playbook entries carry the other seat's list (issue #3610)

> **Dated:** 2026-12-18, Rome, at `b513f80f6`. The store read is the one
> served after issue #12726 (`~/playbook-runs/store-12726/entries.jsonl`,
> private, on the owner's MacBook). Its rebuild under the new columns is
> `~/playbook-runs/store-3610/rebuilt.jsonl`. Only aggregates appear here.

**Question.** The `need` family now has an `opp` side: the other seat's Deck
Needs, read from its list (ADR 0192, Amendment VI). An entry stored without
that list reads zero there, and nothing is backfilled. How many entries carry
the list, and how many light the columns once the store is rebuilt? The
answer decides nothing in issue #3610. It says when the Weight Fit can price
the `opp` columns (ADR 0192, Decision 8).

**Verdict up front.**

- **1818 of 3392 entries (53.6%)** carry the other seat's list
  (`position.deckKnowledge` with `seat: "opp"`).
- Nearly all of them are synthetic: 1795 of 1914 synthetic entries carry it,
  23 of 1420 must-tier entries do, and none of the 58 owner entries does.
- **None of the 119 mulligan entries** carries it. They were dealt with no
  opponent (`playbook:synthetic` mulligan rounds).
- After `playbook:rebuild` (3391 rebuilt, 1 refused), **559 entries** have a
  non-zero `need.*.opp` column: 556 synthetic and 3 must-tier. 538 of them
  state at least one requirement (`need.requirements.opp`). The rest carry a
  list whose cards state none that the family reads.
- For comparison, 1057 entries light a `need.*.self` column.

## Method

1. One pass over the entries file. An entry counts when its position's
   `deckKnowledge` holds an element with `seat: "opp"`. Sources are by
   `source.kind`. Mulligan entries are those whose every candidate key is a
   mulligan candidate.
2. `bun run playbook:rebuild -- --store <store-12726>/entries.jsonl --out
<store-3610>/rebuilt.jsonl`, then one pass over the rebuilt position
   vectors.

## What moves the count

- **From now on, a mulligan question** carries the other seat's list wherever
  the level grants it (`mulliganSpotOfState` reads it from the search's Deck
  Knowledge, and `mulliganPosition` writes it).
- **The synthetic positions and paired games** already wrote both lists.
- **Human-play captures** (Verdict Proposals, designated-player decisions)
  record no list into the Verdict, not even the seat's own. That is unchanged
  here. The deciding seat there is the human, and the level grants the Bot
  the human's list, not the other way round.
