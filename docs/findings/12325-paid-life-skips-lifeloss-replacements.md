---
title: A paid life cost skips the life-loss replacements
discoveredBy: 12325
status: draft
confidence: medium
---

**What is wrong.** CR 119.4 says a player who pays life "loses that much
life". The engine pays a life cost through `payLifeCost` (`gre/state.ts`),
which subtracts the life and records it, but never runs
`applyLifeChangeReplacements`. A "lose life" effect goes through
`loseLifeEmitting`, which does. So a CR 614 replacement of life loss ("If you
would lose life, …") meets an effect's loss but never a payment's.

**Evidence.** `payLifeCost` against `loseLifeEmitting` in `convex/gre/state.ts`.
The CR 616.1 gate `activationCostMayOweReplacementOrder` (`gre/activation.ts`)
counts a `cost.life` leg as raising an event, so a life-cost mana ability
(Mana Confluence) is probed for a replacement-order choice that the payment
can never raise. The probe is only an over-approximation and asks nobody.
Issue #12325's test of the auto-tap funding site therefore uses a counter cost
leg instead of a life payment.

**Why it may not deserve its own issue.** It depends on which life-loss
replacements the catalogue ships, and whether any of them should see a payment.
Most "can't lose life" effects are not replacements, and a paid cost must
still be payable (CR 119.4b, CR 118.3).
