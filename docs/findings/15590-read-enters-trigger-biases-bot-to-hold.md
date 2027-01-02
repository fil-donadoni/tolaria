---
title: A read enters trigger makes the Bot hold Eternal Witness where a plain 2/1 is cast
discoveredBy: 15590
status: draft
confidence: medium
---

**What is wrong.** On the fit `derive:sync` wrote after PR #15572
(`latentCreatureDiscount` 0.70 → 0.89, `deploymentDelayDecay` 0.74 → 0.64), the
Bot holds Eternal Witness postcombat on three Forests. It holds it with a Craw
Wurm or a Forest in the graveyard to return, and with an empty graveyard.
Re-scope the Witness's head off its own entry (`scope: "another-yours"`),
making it a plain 2/1, and the Bot casts it on every one of those boards. The
hold value of the unfired trigger in hand beats the card it returns now. A
player casts the Witness there: nothing is gained by waiting.

**Evidence.** With the fit as it was before that derive, the Craw Wurm board
cast the Witness 5/5. Put back either `latentCreatureDiscount` or the two
deployment decays, and it casts again. The Bot casts only when the returned
card can be cast the same turn: four Forests and Llanowar Elves, the board the
mechanism entry now uses.

**Why it may not deserve its own issue.** The `must` pair "Eternal Witness:
kept back for the plain body while the graveyard is empty" and its
Swords-to-Plowshares anchor (in `knownFailures.ts`) already pose the
cast-versus-hold question for this card. This may be one more reading of that
known failure, not a separate gap.
