---
title: The Bot gives up its best graveyard card when an opponent makes it exile one
discoveredBy: 14049
status: draft
confidence: high
---

**What is wrong.** "Target player exiles a card from their graveyard" (Relic of
Progenitus, Scrabbling Claws, Merrow Bonegnawer) asks the Bot for a
`choose-graveyard-card`, and the live client answers with the most valuable card
of the pile.

**Evidence.** `chooseResolution` (`src/lib/ai/brain.ts`, case
`choose-graveyard-card`) submits `bestFirst(candidates)`, the default written for
"return a card from your graveyard to your hand". The search has no answer for
the exile either: `forcedChoiceAnswer` covers only the return to hand.

**Shape of a fix.** Issue #14049 did the hand half: `choicePicksAnImposedExile`
(`convex/gre/ai/searchDestination.ts`) reads the destination and the player off
the script, and the shared shed order answers. The graveyard half needs an order
of its own, since a graveyard card is worth what it can still do from there.
