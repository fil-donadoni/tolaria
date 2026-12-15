---
title: The intervening "if" re-check reads the source's live controller, not the ability's
discoveredBy: 12794
status: draft
confidence: medium
---

**What is wrong.** For a triggered ability "you" is the controller of the object
when the ability triggered (CR 109.5). The CR 603.4 re-check at resolution hands
the predicate a view of the source as it is now, so `self.controllerId` is
whoever controls the source at that moment. If the source changes controller
with the trigger on the stack, "if a card left your graveyard this turn" reads
the new controller's tally: the ability can be removed when it should resolve,
or resolve when it should do nothing.

**Evidence.** `resolveTopOfStack` in `convex/gre/state.ts` builds `selfView` from
`findOnBattlefield(state, top.triggerSourceId)` and passes it to
`ability.interveningIf`; `conditionHolds` in `convex/cards/compiledTriggers.ts`
looks the player up by `self.controllerId`. The same read serves
`lands-played-this-turn`, `spells-cast-this-turn`, `life-changed-this-turn`,
`graveyard-count`, `controls` and the rest, so a fix belongs in the shared
re-check, not in one kind. Read from the code, not reproduced by a test.

**Why it may not deserve its own issue.** It needs a control change in response
to a trigger that has a "you" condition, which few shipped cards can do at
instant speed. A condition about the source itself must keep reading the live
permanent, so the fix is to the controller alone.
