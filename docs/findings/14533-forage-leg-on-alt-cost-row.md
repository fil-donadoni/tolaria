---
title: The client announces an alternative-cost row under a forage permission without the forage half
discoveredBy: 14533
status: draft
confidence: medium
---

**What is wrong.** Under a graveyard permission that charges a forage, picking a
row of the alternative-cost picker (or being sent straight to the only one)
announces the cast without `additionalCostLegId`. The server then refuses it:
"must choose which additional cost to pay". The leg picker is reached only when
that menu does not open.

**Evidence.** `src/hooks/useHandCardCommit.tsx`: `altCostPickerOverlay`'s
`onSelect` and the single-row branch of the picker decision both call
`commitAnnounceCast` with no leg, ahead of the `payableAdditionalCostLegsForCard`
step. Read from the code, not clicked. The Bot is unaffected:
`withPermissionCostLegs` (`convex/gre/moves.ts`) puts the leg on every Move.

**Reach.** Exalted Angel (morph) and Ragavan, Nimble Pilferer (dash) under the
forage permission; their printed cast opens the same picker. An adventurer or
bestow card has no second row there and reaches the leg picker.

**Why it may not deserve its own issue.** It needs a forage permission together
with a creature that has an alternative cost of its own.
