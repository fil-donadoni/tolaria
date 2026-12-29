---
title: The Bot's search does not charge a plain mandatory discard cost
discoveredBy: 14406
status: triaged
issue: 15171
confidence: high
---

**What is wrong.** A spell with "As an additional cost to cast this spell,
discard a card" is cast in the search tree without the discard. The tree prices
the cost at zero, and the stack item carries no `additionalSacrificeSnapshot`, so
a script that reads the discarded card (`costVictimMatchesFilter`) always reads
false there: the Bot never sees the 2 damage of Grab the Prize.

**Evidence.** `applyAdditionalCostLegForSearch` (`convex/gre/applyMove.ts`)
returns early unless the cost is a chosen `oneOf` leg or an announced X, and its
comment names every other mandatory cost as an omission. The live cast is right:
`commitCast` pays the leg and stamps the snapshot.

**Why it may not deserve its own issue.** The Bot still plays these spells. What
is wrong is how it ranks them, and charging the cost moves the score of every
such spell, so it needs `/bot-change`'s measurement and not a line in a grammar
pull request.
