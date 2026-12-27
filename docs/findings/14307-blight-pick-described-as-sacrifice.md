---
title: describeMove names a blight cost pick "sacrificing"
discoveredBy: 14307
status: draft
confidence: high
---

**What is wrong.** Issue #14307 added a `"blight"` action to the cast's
permanent-cost picks (`SacrificeRequirement.action`, `gre/sacrificeChoice.ts`):
the pick stays on the battlefield and takes N -1/-1 counters. `giveUpVerb` in
`convex/gre/describeMove.ts` knows `return`, `exile` and `tap` and falls back to
"sacrificing" for everything else, so a Requiting Hex move whose optional cost is
paid reads "(sacrificing Hill Giant)" in Bot traces and verdict labels.

**Evidence.** `convex/gre/describeMove.ts` `giveUpVerb` — the last branch of
the ternary is `"sacrificing"`; a `"blight"` branch reading "blighting" is the
whole fix.

**Why it may not deserve its own issue.** It is a label, not a rule: the move
itself pays the right cost. It was left out of PR for issue #14307 only because
`describeMove.ts` sits on the Bot globs and pulls the full Bot job into the gate;
the next Bot-touching change can carry the one line.
