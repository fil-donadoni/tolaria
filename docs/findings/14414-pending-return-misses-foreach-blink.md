---
title: The evaluator does not credit a delayed return written as a forEach over captured picks
discoveredBy: 14414
status: draft
confidence: medium
---

**What is wrong.** `pendingBattlefieldReturns` (`convex/gre/ai/pendingReturn.ts`)
reads only body-level `moveZone`s of a scheduled delayed trigger, keyed by a
single bound card id in the payload. An "exile any number of … return those
cards at the beginning of the next end step" trigger returns its cards through
a `forEach` over a captured set. Once that trigger has resolved in the search,
the leaf evaluator treats the exiled permanents as gone for good until the end
step brings them back.

**Evidence.** The hand-face fix for issue #14414 (`ownBlinkedPicks`) reads this
shape statically. The state-face twin still fails closed. Inside the search,
the trigger's `choose-permanents` pick therefore sees any non-empty pick as a
board loss, so the Bot will exile nothing even when a permanent's enters
trigger would be worth replaying.

**Why it may not deserve its own issue.** Only one shipped card has this shape
today (Yorion, Sky Nomad), and picking nothing is legal and never a loss. It
matters only when a deck pairs the blink with enters-trigger permanents.
