---
title: Floating mana keyed to one card is dropped from a lowered position without refusing
discoveredBy: 12483
status: draft
confidence: high
---

**What is wrong.** `specFromState` reports a `restrictedMana` unit carrying a
`castableCardId` (Ice Cauldron's replayed mana) in `dropped` only, never in
`notCaptured`. The verdict pipeline refuses on `notCaptured`, so a position with
that mana floating lowers as if the pool were empty, and the cast it pays for is
missing from the rebuilt candidates.

**Evidence.** `convex/gre/scenarioBuilder.ts`, the `instanceKeyed` branch of
`specFromState`; `RESTRICTED_MANA_KEY_DISPOSITION.castableCardId` is
`"reported"`. The reason given there ("every rebuild reassigns instance ids") no
longer holds: `ScenarioCard.notedMana.castableCard` names the same card by zone
reference (`gre/scenarioManaModifiers.ts`), and the unit could do the same.

**Why it may not deserve its own issue.** One shipped card makes such mana.
