---
title: a rebuilt board makes a creature summoning sick when two control effects name it
discoveredBy: 14687
status: draft
confidence: high
---

**What is wrong.** `buildStateFromScenario` replays the static control effects
one source at a time. When both seats have one on the same creature, the
creature is handed over and then handed back, and each hand-over marks it
summoning sick (CR 302.6). A creature its controller had since before the turn
comes back unable to attack.

**Evidence.** Hill Giant owned by seat 0, a Control Magic of seat 1 on it, then
a later Control Magic of seat 0. Lowered with `me` = seat 1 and rebuilt, the
controller is right and `isSummoningSick` is `true`. It was already so before
issue #14687; that change fixes only the seating where the rebuild minted the
two in the wrong order. The board is in
`convex/gre/__tests__/scenarioBuilderTimestampOrder.test.ts`, "two control
effects on one creature", which asserts the sickness for seat 0 only.

**Why it may not deserve its own issue.** It needs two control effects of
opposite seats on one creature, a rare board.
