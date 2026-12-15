---
title: The pair check refuses a derived step half whose combat rules the step ended
discoveredBy: 12483
status: draft
confidence: high
---

**What is wrong.** `deriveRightHalfPosition` removes the combat rules a step
boundary ends (`clearCombatScopedRules`, `clearTurnScopedRules`), but
`stepDefect` does not erase `combatRules` from the two halves before comparing
them, on the spec or on the cards. A half derived from an anchor carrying any of
them differs from it "beyond the Discriminant", so the pair is refused.

**Evidence.** `convex/gre/ai/verdicts/pairDiff.ts`: neither `STEP_KEYS`,
`NEW_TURN_KEYS` nor the per-card clears of `stepDefect` name `combatRules`
(issue #12482 changed only `pairDerivation.ts`). Run on a turn step from an
anchor with one rule on a card and one on the game: "differs beyond the
Discriminant at .spec.cards[0].combatRules, .spec.combatRules".

**Why it may not deserve its own issue.** It is the missing half of issue
#12482, and the sweep has never seen the family.
