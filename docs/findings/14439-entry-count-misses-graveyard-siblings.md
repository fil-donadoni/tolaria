---
title: An entry count of your graveyard misses the cards returning beside it
discoveredBy: 14439
status: draft
confidence: medium
---

**What is wrong.** CR 614.12 sizes "enters with a +1/+1 counter on it for each
creature card in your graveyard" before the permanent enters, while every card
that event returns is still in its graveyard. The entry count puts back the
entering card itself (`countTermAsEntering`, `fromGraveyardOf`). It does not put
back the other cards of a simultaneous return. So a Golgari Grave-Troll that
Living Death returns counts itself, but not the other creature cards leaving
the graveyard with it.

**Evidence.** `convex/gre/state.ts` `stageReanimatedOnBattlefield` passes
`fromGraveyard` for the one card it stages. The batch path
(`enteringTogether`) knows the sibling ids, but not which zone each one left,
and by then the siblings are already out of the graveyard.

**Why it may not deserve its own issue.** It only matters for a mass return
from graveyards that includes a graveyard-counting entry card. The fix is a
"left graveyard" record per batch member, threaded into the same applier.
