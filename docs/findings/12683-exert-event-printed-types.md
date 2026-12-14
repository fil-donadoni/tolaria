---
title: PERMANENT_EXERTED snapshots the printed type line, not the layered one
discoveredBy: 12683
status: draft
confidence: medium
---

**What is wrong.** `exertPermanent` (`convex/gre/exert.ts`) fills the event's
`permanentTypes` / `permanentSubtypes` from the card's printed definition
(`tryGetDefinition`), not from the layer-applied characteristics (CR 613.1d).
The new `exerted` Trigger Head's filter reads those fields, so "Whenever you
exert a creature" judges an exerted animated land, or a creature that stopped
being a creature, by its printed type.

**Evidence.** `convex/gre/exert.ts` `exertPermanent` →
`def?.types ?? []`; `convex/cards/abilities/triggers/exertedTrigger.ts` builds
its filter candidate from `event.permanentTypes`.

**Why it may not deserve its own issue.** No shipped or compiled card reaches
it today: the only exert-as-cost permanents are creatures (or Arena of Glory, a
land that is not animated), and the five "Whenever you exert a creature" cards
are still unparsed behind the exert static line. It becomes real only when a
type-changing effect meets an exert payer and an exert watcher.
