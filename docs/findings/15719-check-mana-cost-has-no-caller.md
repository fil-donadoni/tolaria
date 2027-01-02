---
title: checkManaCost has no production caller and reads a cost stored in `generic` as free
discoveredBy: 15719
status: draft
confidence: high
---

**What is wrong.** `checkManaCost` is exported from the engine, but only a test
calls it. It also reads generic mana from a numeric `X` alone, so for a cost
that was not normalized, such as `{ generic: 2 }`, it answers "payable" on an
empty pool. Its private printer, `formatManaCost`, is reachable only through it.

**Evidence.** `convex/gre/state.ts`, `checkManaCost`: the only calls are in
`convex/gre/__tests__/hybridManaPayment.test.ts`. Every real payment goes
through `normalizeManaCost` and `isManaCostCovered`, which are right.

**Why it may not deserve its own issue.** No game reaches it. Deleting
`checkManaCost` and `formatManaCost` with their assertions is a few lines, for
whoever next edits the payment code.
