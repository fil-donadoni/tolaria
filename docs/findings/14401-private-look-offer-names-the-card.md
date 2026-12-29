---
title: The offer on a privately looked-at top card tells the opponent what the card is
discoveredBy: 14401
status: draft
confidence: high
---

**What is wrong.** "Look at the top card of your library. If it's a land card,
you may put it onto the battlefield tapped" raises its choice only when the card
matches. `projectPublicState` for the other seat carries the prompt and the
filter, so a player who declines has still shown that the card is a land. A look
is private (CR 701.20e).

**Evidence.** `topCardPick` and `lowerTopCardOffer`
(`convex/oracle/lowerEffects.ts`): a `choice` with a `filter` and
`count: { min: 0, max: 1 }`. The `choice` executor
(`convex/gre/effects/interpreter.ts`) skips a pick with no candidate, so a card
that does not match raises nothing. `bringFromOutsideGame` raises an empty pick
to avoid this same leak.

**Why it may not deserve its own issue.** The offer to the battlefield did this
before issue #14401, which added the offers to the hand and Kinship. Across a
table, the opponent also sees a player stop to think. An empty pick would cost
one more click on every miss, so this is the owner's trade-off.
