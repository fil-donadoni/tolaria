# Convex I/O analysis: cost model and checklist

Read on demand. The rule is ADR 0188: every change that stores or reads
Convex data owes an I/O analysis, first in the Agent Brief (a
`**Convex I/O:**` paragraph) and then in the PR (a `Convex I/O:` line). This
file is what that analysis is made of.

## The cost model

- **A read is billed by the whole document.** Reading one boolean from a row
  that also carries a big array pays for the array.
- **A write re-runs every subscribed query** whose read set includes the
  written document. Each re-run is one function call plus all of its reads.
  The cost of a write is its own bytes plus the fan-out it triggers.
- **A read set is also an invalidation set.** A `.collect()` over an index
  range puts every document in that range into the query's read set. A write
  to any one of them re-runs the query for every subscriber. A point lookup
  (`.withIndex(...).eq(a).eq(b).unique()`) does not do this.
- **Local data is not production data.** The dev deployment is local and its
  rows are often a fraction of production size, game rows especially. Never
  size a hot row from local data alone.

The recurring bug class is a cold field on a hot row: a field read rarely,
sitting on a row that is read on every call or by every open subscription.
Look for that shape first.

## The analysis

For every read or write path the change adds or touches, state:

1. **Documents per call**: which tables, how many documents read and written.
2. **Size**: bytes per document, measured (see § Measuring).
3. **Frequency**: what triggers the path, such as per pick, per priority
   pass, per page view or per cron tick.
4. **Fan-out**: which subscribed queries re-run when it writes, and how many
   clients hold those subscriptions.

Then go through the checklist below. For each item, say whether it was
applied, or why it does not apply.

## Checklist

1. **Hot and cold apart.** A field not needed on the hot path does not live on
   the hot row. Split it into a child table behind ONE seam module that owns
   it. The established pattern is `convex/limitedSeatStore.ts` and
   `convex/limitedCubePoolStore.ts`; ADR 0179 does the same for game libraries.
2. **Point lookup over range read.** Index exactly what you filter on, prefer
   `.unique()` on a natural key, and bound every range with `.take(n)`. A
   full-table scan, or `.filter()` with no index, needs a written
   justification.
3. **Read once what does not change.** Data that is fixed for the lifetime of
   an entity (an event, a game) is not re-read on every call. Freeze a compact
   snapshot at creation (issue #10902). Data that is the same for every
   deployment belongs in a checked-in seed file, not in the database.
4. **Skip unchanged writes.** Compare before you write when a payload is often
   identical. An identical write still triggers the subscription fan-out
   (ADR 0179).
5. **Wake-up rows for subscribers.** When many clients must notice a change to
   a fat row, give them a tiny companion row to subscribe to, such as
   `gameTicks` next to `gameStates`. They then read the fat row only when it
   matters.
6. **Mirror small hot facts** onto the row that is already read, rather than
   re-reading a second table on every call. One example is the `solo` and
   `vsAi` flags mirrored onto `gameStates` in PR #2521.
7. **Compact repeated strings.** Long ids repeated many times in one document
   go through an intern table (PRD #1776, `convex/gre/serialize.ts`).
8. **One subscription per datum on the client.** Two components subscribing
   with different arguments to the same data pay twice (issue #10896).

## Migrating stored data

A change that moves stored data follows these rules:

- The legacy field stays declared in the schema.
- Reads fold in the inline copy whenever no child row exists yet.
- An idempotent `internalMutation` backfill moves the data and returns
  `remaining`.

The deploy is not done until the backfill has run on production. Deploying
from the base branch does not run it: run it by hand with
`bunx convex run --prod <module>:<fn> '{}'`.

## Measuring

- **Read set, in tests.** `convex/__tests__/fixtures/inMemoryDb.ts` records
  `reads`, and the game mutation harness records `gets`. A change that narrows
  a read set owes a test asserting on it: a result-shaped assertion passes
  whichever rows were read.
- **Document size, locally.** Run the path on the local deployment and sum the
  JSON size of the documents it read. This is good enough for rows whose size
  does not depend on production play.
- **Document size, in production.** Agent sessions cannot read production
  tables directly: the tool classifier denies `convex data --prod`. Ask the
  owner to run
  `bunx convex data --prod <table> --format jsonl --limit 40 > <file>` with `!`,
  then sum the line lengths.
- **Per-function totals.** The Convex dashboard's usage page breaks Database
  I/O down by function, which is the number an incident starts from. Numbers
  quoted in a document go in `docs/research/`, dated by sha (CLAUDE.md
  § Development cycle step 10).

## The PR line

`pr:body-check` asks for it when the diff reaches Convex data
(`scripts/lib/convex-io.ts`).

```text
Convex I/O: submitPick reads 1 snapshot doc instead of every cardRatings/cardArchetypes/cardCapabilities row of the event's scopes; read-set test in limitedEvents.snapshot.test.ts
Convex I/O: none (prose-only change)
```
