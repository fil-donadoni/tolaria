---
title: A {T} choice between two multi-mana outputs is read as a mix of both
discoveredBy: 14529
status: draft
confidence: medium
---

**What is wrong.** A source printing "{T}: Add {U}{U}{U} or {G}{G}{G}" is
counted by the castability census as three units that are each {U} or {G}, so a
{U}{G} cost is offered "Cast" although one tap adds only one of the two.

**Evidence.** The slot-by-slot union in `producibleManaUnitsWithDebt`
(`convex/gre/manaAvailability.ts`), raised by the review of issue #14529; read,
not run, for the free side. The costed side reads one option at a time since
that issue.

**Why it may not deserve its own issue.** It errs toward offering, the payment
then refuses, and no shipped card of this shape was counted.
