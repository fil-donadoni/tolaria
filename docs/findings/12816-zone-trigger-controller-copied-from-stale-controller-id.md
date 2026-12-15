---
title: A trigger that fires from a graveyard or exile is controlled by the source's last controller, not its owner
discoveredBy: 12816
status: draft
confidence: medium
---

**What is wrong.** CR 113.8 gives a triggered ability whose source had no
controller to the source's owner. `collectZoneTriggers` (`convex/gre/triggers.ts`)
builds the stack item through `buildTriggerItem`, which copies
`self.controllerId`. A card cast by a non-owner keeps its caster there after it
leaves the stack, so its graveyard trigger goes to the caster.

**Evidence.** `sendStackItemToGraveyard` (`convex/gre/state.ts`) puts the item
into its owner's graveyard and never writes `controllerId`, and
`buildTriggerItem` sets `castById: self.controllerId` over a spread of the
source. Found by reading the two functions; no game was played to show it.

Gaea's Blessing works around it: its body reads `$event.ownerId`, and since
issue #12816 the compiler emits the same for "your graveyard" behind a
`library-to-graveyard` head. Every other "you" on a graveyard-functioning
trigger still reads `"controller"`.

**Why it may not deserve its own issue.** It needs a card cast by a non-owner
that later triggers from its owner's graveyard, which is rare. The fix is small
(the zone scan names the owner as controller), and would make the
`$event.ownerId` spelling redundant.
