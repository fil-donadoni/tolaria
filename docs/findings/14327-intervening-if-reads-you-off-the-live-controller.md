---
title: The intervening-if re-check reads "you" off the source's current controller
discoveredBy: 14327
status: draft
confidence: high
---

**What is wrong.** At resolution every condition of `conditionHolds`
(`convex/cards/compiledTriggers.ts`) but `was-cast` takes "you" from
`self.controllerId`, the player who controls the source now. CR 109.5 makes it
the ability's controller, fixed as it triggered: steal the source of "When this
creature enters, if you control a Swamp, …" in response and the re-check counts
the thief's lands.

**Evidence.** `resolveTopOfStack` (`convex/gre/state.ts`) now sets
`abilityControllerId` on the re-check's view and `was-cast` reads it.
Overwriting `controllerId` instead is wrong: evolve reads the source's power
through the layers off the same view (test "the source stolen in response" in
`convex/gre/__tests__/evolve.test.ts`).

**Why it may not deserve its own issue.** It needs a control change of the
source while its own trigger is on the stack; the fix is to read
`abilityControllerId` in each "you" condition.
