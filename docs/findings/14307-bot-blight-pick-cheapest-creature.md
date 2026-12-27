---
title: The Bot answers a blight cost pick like a sacrifice, cheapest creature first
discoveredBy: 14307
status: draft
confidence: medium
---

**What is wrong.** A blight cost leg (CR 701.68a, issue #14307) is answered by
the same `completeSacrificeSelection` fill the Bot uses for a sacrifice
(`convex/gre/applyMove.ts`), which takes the cheapest creature first. A
sacrifice wants the least valuable creature. A blight wants the creature that
best survives its -1/-1 counters, so the Bot may blight a 1/1 and lose it.

**Evidence.** The review of PR #14957 traced `applyMove.ts` (the kicker
permanent-leg fill) to `completeSacrificeSelection`. The search applies the pick
through `applySacrificeSelection`, which honours the `"blight"` action, so the
Bot values the result on the correct board. It just chooses badly.

**Why it may not deserve its own issue.** One shipped card (Requiting Hex)
reaches it, and the Bot still plays and values that card. It becomes worth a
ticket once blight as an effect ("you may blight N. If you do") ships and the
pick happens on every turn.
