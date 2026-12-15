---
title: The bot-reach subtype sweep reads triggeredAbilities off an unexpanded definition
discoveredBy: 12881
status: draft
confidence: medium
---

**What is wrong.** `convex/gre/ai/botReachSubtypeSweep.ts:83` calls
`sweptSubtype(def.triggeredAbilities ?? [])` on the definition it is handed.
The Oracle and Target sweeps hand `playBotReach` an UNEXPANDED definition
(`scripts/lib/bot-reach-player.ts`, `scripts/target-bot-reach.ts`), so since the
Trigger Descriptor migration (PRs #12746 → #12828) a subtype-sweep trigger
declared as a `triggerDescriptors` entry gets no pose: the sweep silently stops
seeing it.

**Evidence.** Found while repairing issue #12881, where the same shape — a
definition read before `expandDefinition` — made a test see zero triggers on a
migrated land. `botReachCountedAmount.ts:128` already reads both fields, and
`botReachTriggers.ts` exports `expandedTriggeredAbilities(def)`, the accessor
the subtype sweep should use. The play Bot itself is unaffected: its readers go
through `tryGetDefinition` / `getDefinition`, which expand.

**Why it may not deserve its own issue.** It is a harness (reach sweep), not the
play Bot; if no migrated card carries a subtype-sweep trigger today, it is a
one-line fix to fold into the next bot-reach change.
