---
title: removing a band's blocked member from combat unblocks its blocker from the rest of the band
discoveredBy: 12814
status: draft
confidence: medium
---

`removePermanentFromCombat` (`convex/gre/state.ts`) strips the removed attacker
from every blocker's `blockerAssignments` entry. The block graph records only
the member a blocker was assigned to, and the rest of the band is expanded from
it on read (`getEffectiveBlockGraph`, `convex/gre/banding.ts`).

So when that member is removed from combat without leaving the battlefield, the
blocker's entry is empty and it no longer blocks the other members, although it
became a blocker of each of them as the block was declared (CR 702.22h) and
nothing removed it from combat. Readers affected: combat damage, and every
condition over "creatures blocking that creature".

A member that leaves the battlefield is handled: its id becomes a tombstone in
both the assignment and the band. Found by reading, not reproduced.
