---
title: Five Domain golden fixtures clear nothing since the generator seeds basic lands
discoveredBy: 11149
status: draft
confidence: high
---

**What is wrong.** `convex/oracle/__tests__/goldenFixtures.test.ts` ("every
registered fixture is golden") is red on the base. Gaea's Might, Drag Down,
Tribal Flames, Exotic Disease and Spore Burst each "exhibit no card-dependent
form — it clears nothing": the smoke generator now seeds basic lands for a
Domain amount (issue #11052, PR #14942), so the form those fixtures existed to
clear is modelled.

**Evidence.** The test reds the same five names with the base's
`scenarioGenerator.ts` (commit 46354b8ed) checked out, so the red is the base's,
not the issue #11149 diff's.

**Repair.** Retire the five rows from `convex/oracle/grammar/fixtures.ts` and
`cr:ledger prune` their citations. `convex/oracle/__tests__/domainAmount.test.ts`
and `massPump.test.ts` look these fixtures up by name, so inline their Oracle
rows there first. Then diff the lockfile states after `oracle:compile`: a card
that still raises a Domain form may need one of the five back as its fixture.

**Why it may not deserve its own issue.** Scheduled Health files it as a
`health-red` issue on its next run.
