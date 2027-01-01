---
title: "Shuffle it into its owner's library" skips the shuffle once the card has left
discoveredBy: 14434
status: draft
confidence: medium
---

**What is wrong.** CR 701.24c: an effect that shuffles specific objects into a
library shuffles that library even when none of those objects is where it is
expected. The encoding every "shuffle it into its owner's library" trigger
uses moves `$source` into the library with a `bind`, then shuffles
`{ ref: "<bind>.owner" }`. When the card left the graveyard before the trigger
resolved, the move finds nothing, the bind is never set, and the shuffle is
skipped too: the library keeps its order.

**Evidence.** Hand-written Worldspine Wurm (`convex/cards/sets/rtr/green.cards.ts`)
and Emrakul, the Aeons Torn (`roe/colorless.cards.ts`) carry it; the compiled
form (`lowerMoveFrame`'s `shuffle` branch in `convex/oracle/lowerEffects.ts`,
issue #14434) copies it so gold stays equal. The owner has no other ref there:
`$source.owner` reads only the battlefield, and the head events spell the
owner under different keys (`$event.ownerId`, `$event.creatureOwnerId`).

**Why it may not deserve its own issue.** The order of a library no player
has looked at is already random; the shuffle only matters when a player knows
part of it (a scry, a known top card) and the card was moved away in response.
A fix needs an owner ref for a card in any zone, which would be an Op-surface
change on its own.
