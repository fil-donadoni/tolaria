---
title: Cards two players put onto the battlefield at once enter one after the other
discoveredBy: 14412
status: draft
confidence: medium
---

**What is wrong.** When each player puts a card from their hand onto the
battlefield at the same time (CR 101.4), the script does it with one `moveZone`
per player. An "as it enters" replacement on the second card (a Clone) can then
see the first one already on the battlefield (CR 614.12a).

**Evidence.** Stronghold Gambit's tie branch
(`convex/cards/sets/nem/red.cards.ts`) and Show and Tell's `forEach`
(`convex/cards/sets/usg/blue.cards.ts`): the engine's `enteringTogether` covers
the ids of one Op only. Read from the code, not reproduced. Enters triggers are
correct: each newcomer sees the other (`strongholdGambit.test.ts`).

**Why it may not deserve its own issue.** It needs a copy-as-enters creature
picked beside another permanent. It would be one line on an issue about
simultaneous entry across players.
