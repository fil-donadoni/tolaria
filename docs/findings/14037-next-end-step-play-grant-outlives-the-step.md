---
title: '"Until your next end step" play grants end at cleanup, not as the end step begins'
discoveredBy: 14037
status: draft
confidence: medium
---

**What is wrong.** A `grantCastFromExile` with the `until-next-end-step` window
("you may play those cards until your next end step") is revoked by the cleanup
sweep of the turn it names. The printed duration ends as that end step begins,
so the grantee can still cast an instant from exile during the end step.

**Evidence.** `convex/gre/state.ts` stamps the window as a turn number
(`untilNextEndStepTurn`), and `exileGrantLapsesAtCleanup` in
`convex/gre/phases.ts` is the only place that reads it back. Dragonhawk, Fate's
Tempest shows it: with its delayed damage trigger on the stack in the end step,
its controller can still cast one of the exiled cards and lower the damage.

**Why it may not deserve its own issue.** It needs an instant or a flash card
among the exiled cards and mana left in the end step. If one more card with the
window ships, a revocation on entering `END_STEP` closes all of them.
