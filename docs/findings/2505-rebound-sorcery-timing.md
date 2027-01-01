---
title: A sorcery with rebound is never castable in its upkeep window
discoveredBy: 2505
status: draft
confidence: high
---

**What is wrong.** A rebound cast happens as its delayed trigger resolves, in
the caster's upkeep. `getLegalActions` sends it through the free-exile branch,
which runs the ordinary timing gate (`timingZone: "exile"`), so a sorcery is
refused there. The madness branch runs no timing gate for this same reason.

**Evidence.** `convex/gre/rules.ts`, the `isFreeExileCast` branch. A temporary
Rout variant with `staticAbilities: ["rebound"]` and no flash rider, with
`openReboundCastWindow` opened in its owner's upkeep, gets no `"cast"`.

**Why it may not deserve its own issue.** The only shipped rebound card,
Ephemerate, is an instant. It becomes a live bug with the first rebound sorcery.
