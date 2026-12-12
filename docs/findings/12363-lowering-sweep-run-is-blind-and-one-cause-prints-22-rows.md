---
title: The lowering sweep prints no progress, splits one cause into 22 rows and leaves castById ungrouped
discoveredBy: 12363
status: draft
confidence: high
---

**What is wrong.** Three things in the sweep's report and runner, seen on the
modern round-robin (`docs/research/lowering-sweep-modern-round-robin.md`).

1. A shard writes its file only when it ends and logs nothing before. The run
   took 14 h 20 min; for all of it the only signal was that the processes were
   alive. A stuck shard and a slow one look the same.
2. The `lowering-threw` message class keeps the list of Equipment names, so one
   cause (an Equipment attached to a face-down permanent) prints as 22 rows.
   The masking that collapses card names elsewhere does not reach a
   comma-separated list.
3. The field-family grouping has no family for `castById` and `targets`: they
   land in `other`, which is then the largest family (94.9% of the
   `state-not-captured` refusals).

**Evidence.** `src/lib/ai/selfplay/loweringSweep.bot.test.ts` writes the report
after `runLoweringSweep` returns and nowhere else. The 22 rows and the `other`
family are in the committed table.

**Why it may not deserve its own issue.** The run is done once by hand, and
issue #11513 regroups the fields by hand anyway. A line per finished pairing
is worth it only if the sweep is re-run after the family children land, which
user story 6 of PRD issue #11509 expects.
