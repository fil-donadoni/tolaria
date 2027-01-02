---
title: Combat lifelink gains life once per recipient, not once per source
discoveredBy: 14514
status: draft
confidence: high
---

**What is wrong.** A single attacker with lifelink that deals combat damage to
two recipients at once (two blockers, or a blocker and the player through
trample) gains life twice. CR 702.15e gives separate life gain events to
separate SOURCES; one source dealing damage once is one life gain. The total is
right, but a "whenever you gain life" ability triggers twice and a "gain that
much plus 1" replacement applies twice.

**Evidence.** `convex/gre/phases.ts` calls `applyLifelinkLifeGain` once in the
player branch and once in the permanent branch, per damage event.
`dealDamageToEach` in `convex/gre/state.ts` has the same shape for a lifelink
source. `asOneSourceDamageEvent` (`state.ts`, used by excess damage) already
folds the gains of one source into one.

**Why it may not deserve its own issue.** The life total never differs; only
life-gain triggers and replacements read the event count.
