---
title: The rebound free-cast markers outlive a window whose cast was aborted, so the recast stays open at instant speed for the rest of the turn
discoveredBy: 15489
status: draft
confidence: low
---

**What is wrong.** `announceCast` consumes the `rebound-cast` choice
(`consumeReboundCastChoice`, `convex/gre/rebound.ts`) before it asks whether
the cast is legal. If the cast is then abandoned (targeting or payment
cancelled), the window is gone, but the card still carries `reboundExiled`,
`castableFromExileBy` and `castFromExileWithoutPayingManaCost`. So
`getLegalActions` keeps offering the free recast, with no timing gate
(`isReboundRecast`), until the end-of-turn reset clears the permission
(`convex/gre/state/cardFieldLifecycle.ts`). CR 702.88a allows the cast only
in the upkeep window.

**Evidence.** Code read only; not reproduced. `consumeReboundCastChoice`
clears `state.reboundCastWindow`, while `clearReboundMarkers` runs only on
decline (`declineRebound`).

**Why it may not deserve its own issue.** The leak is older than issue
#15489: an instant with rebound was already exposed the same way. It needs an
aborted cast, and may not happen at all if aborting a cast restores the
pre-announce state. Check that first.
