---
title: A resolved permanent keeps its spell's cost snapshot until the next save
discoveredBy: 12014
status: draft
confidence: medium
---

**What is wrong.** `finalizeSpellResolution` (`convex/gre/state.ts`) puts the
resolved spell item onto the battlefield as it is. It deletes
`castExiledCardIds` and `castFromZone` at entry, but not
`additionalSacrificeSnapshot`. So in memory the permanent carries the spell's
cost snapshot, and every trigger it puts on the stack spreads it
(`buildTriggerItem`). The save codec keeps the snapshot on a stack item
(`compactStackItem`) but drops it from a permanent, because `compactCard` is a
whitelist. A trigger the permanent puts on the stack later therefore carries
the snapshot only if no save happened in between. Its resolution reads it
through `getAdditionalSacrifice*` and the `{ sacrificed: … }` value, so the
same trigger can resolve differently depending on save timing.

**Evidence.** In issue #12014's verdict fixture (`verdictStackLowering.bot.test.ts`,
the evoked Grief), before the save the permanent and both enter triggers carry
`additionalSacrificeSnapshot`. After `expandState(compactState(...))`, only the
triggers carry it.

**Why it may not deserve its own issue.** No shipped card is known to read the
cost snapshot from a trigger the permanent fires after entering. The enter
triggers, which can read it, are built before any save. The fix would
probably be one `delete` once the enter triggers exist, but where that goes
needs the trigger flush order traced first.
