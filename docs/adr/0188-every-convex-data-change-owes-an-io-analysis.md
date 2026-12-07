# Every change that stores or reads Convex data owes an I/O analysis

## Status

accepted (2026-12-01, owner ruling during the triage of issue #10902). The
cost model and checklist this ADR requires live in `docs/agents/convex-io.md`.

## Context

Convex bills a read by the bytes of the WHOLE document. Every write also
re-runs each query subscribed to the written row, and each re-run is one more
function call plus its reads. A design that is correct can still be expensive,
and nothing in the result of a call shows it: the answer is byte-identical
whichever row the data came from.

Every cost incident in this project had the same shape. A cold field sat on a
hot row, a `.collect()` ran where a point lookup would do, or data that never
changes was re-read on every call. Every one was found from the bill, after the
fact:

- PRD #1776 and PR #2521 (2026-08): decklists and the cube pool on hot rows.
- ADR 0179 (2026-11-12): libraries on the `gameStates` row. Database I/O was
  1.55 GB against a 1 GB quota.
- 2026-11-26: the Free tier was exceeded (2.65 GB) and the project disabled.
  The audit filed issue #10896, issue #10897, issue #10900, issue #10901,
  issue #10902 and issue #10903, each a path designed without asking what it
  reads.

The workflow asks every change about the CR, the frontend wiring, the Bot and
the docs. It never asked what the change costs to store and to read.

## Decision

- **Scope.** A change owes the analysis when it adds or changes a table, a
  field, an index, or a code path that reads or writes Convex documents. Code
  paths include queries, mutations, internal functions and actions that call
  them. A new client subscription to an existing query counts too.
- **Two moments.** The analysis appears first in the Agent Brief, as a
  `**Convex I/O:**` paragraph saying what the work will read and write and what
  shape is expected. It appears again in the PR, as a
  `Convex I/O: <analysis>` line, or `Convex I/O: none (<why>)` when the diff
  touches no Convex data.
- **What the analysis says.** For each read or write path the change adds or
  touches, it gives:
    - the documents read and written per call, with their size: measured, not
      guessed;
    - how often the path runs (per pick, per priority pass, per page view);
    - who re-runs when it writes, i.e. the subscription fan-out;
    - each item of the checklist in `docs/agents/convex-io.md`: applied, or
      why not.
- **Optimisation is part of the work, never a follow-up.** Each of these is a
  review finding that blocks landing:
    - a cold field on a hot row;
    - an unbounded `.collect()` where a point lookup or a `.take(n)` would do;
    - re-reading, on every call, data fixed for the lifetime of the entity.
- **A narrowed read set owes a read-set test.** Result-shaped assertions
  cannot see which documents were read. Assert on the read set instead:
  `reads` in `convex/__tests__/fixtures/inMemoryDb.ts`, or `gets` in the game
  mutation harness.
- **Enforcement.** The PR line is mechanical (issue #11454): `pr:body-check`
  refuses a body without it when the diff reaches Convex data
  (`scripts/lib/convex-io.ts`), in the same way it asks for `Docs:`. What the
  analysis says stays a review judgment.

## Rejected

- **A per-function byte budget.** There is no stable baseline. Local rows are
  a fraction of the size of production rows, and a budget fixed today would
  either red healthy changes or wave through bad ones.
- **A periodic audit only.** That is what existed before, and it found every
  problem after the bill arrived.

## Consequences

- A ticket or PR that touches Convex data costs a few more minutes at spec and
  at review. That is the price of not finding the cost from the invoice.
- This ADR does not audit existing tables retroactively. The paths already
  known to be costly have their own issues.
- The Convex cost model moves out of agent memory into the repository
  (`docs/agents/convex-io.md`), where every session and every reviewer can
  read it.
