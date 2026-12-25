---
title: The capability reader does not see a targeted group return as a cheat from the graveyard
discoveredBy: 14674
status: draft
confidence: high
---

**What is wrong.** `walkedCards` (`convex/gre/ai/capabilities/rules/reads.ts`)
reads a `forEach` over `graveyard`, `exiledWithSource` and `bound`. A
`forEach { set: "targets", zone: "graveyard" }` that returns the announced cards
to the battlefield falls through to `null`, so the card gets no `cheat` enabler
placement. The same line with one target (`{ target: 0 }`) gets one.

**Evidence.** Wondrous Revival ("Return up to three target Hero creature cards
from your graveyard to the battlefield") compiles to that sweep since
issue #14674. The filter to read is the card's `targetRequirement`.

**Why it may not deserve its own issue.** Most of the group returns that compile
today carry a mana-value ceiling of 2, which the owner's ruling already leaves
out of the cheat enablers. It matters once an unbounded one is played in a cube
or a metagame deck.
