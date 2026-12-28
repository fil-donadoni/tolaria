---
title: A dies watch outlives the creature it named when that creature is blinked
discoveredBy: 14342
status: draft
confidence: high
---

**What is wrong.** "When that creature dies this turn" (`delayedTrigger`,
timing `dies`) watches an instance id, and a creature that leaves and returns
keeps its id. Make Your Mark on a creature, blink it, then kill it: the Spirit
token is still created, though the creature that died is a new object
(CR 400.7).

**Evidence.** The `dies` block of `collectTriggers` (`convex/gre/triggers.ts`)
matches `watchInstanceId` against `CREATURE_DIED` and never drops the watch on
a `PERMANENT_LEFT` to another zone. Found by the review of issue #14342; the
match predates it, but every "When that creature dies this turn" card the
grammar now reads shares it.

**Why it may not deserve its own issue.** It takes a blink and a death in one
turn. The fix is one drop beside the CR 400.7 watch drops the same function
already does.
