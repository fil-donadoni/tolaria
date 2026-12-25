---
title: The client's target highlight reads power without until-end-of-turn pumps
discoveredBy: 14041
status: draft
confidence: medium
---

**What is wrong.** "Target creature with power 4 or greater" is lit or dimmed on
the board by `matchesPermanentTargetFilters`, which builds its own layer state
from the players and the emblems and never receives `continuousEffects`. The
server counts a Giant Growth there and the power badge shows it, so a 2/2 pumped
to 5/5 should stay dimmed and its click is never sent.

**Evidence.** `src/lib/card-utils.ts`, `matchesPermanentTargetFilters`: the
`state` literal has no `continuousEffects`, while `toLayerState`
(`src/lib/effective-stats.ts`) takes them from the same callers. Read, not run.

**Why it may not deserve its own issue.** The callers
(`useBattlefieldInteraction`, `useBattlefieldVisualState`, `useDivideTargets`,
`target-candidates`) all hold the effects already, so the fix is one more
argument; it can ride the next change to that function.
