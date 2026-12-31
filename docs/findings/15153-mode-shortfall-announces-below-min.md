---
title: A "choose two" spell with one legal mode can be announced with one mode
discoveredBy: 15153
status: draft
confidence: medium
---

**What is wrong.** `chosenModeIdsViolation` (`convex/gre/modeSelection.ts`)
lets a SPELL's announcement fall short of `min` when fewer modes are legal: with
one legal mode out of a "choose two" list, announcing that one mode passes
(`ids.length < Math.min(bounds.min, reachable)`). CR 700.2a says only that an
illegal mode can't be chosen; it gives a spell no leave to choose fewer modes
than it says. The shortfall reads like CR 603.3c / 700.2b, which are about
triggered abilities, carried over to spells.

**Evidence.** The cast gate (`multiModeAnnounceable` in `convex/gre/rules.ts`)
asks the same validator, so a "choose two" spell with one legal mode stays
castable. The test in `castGateTargetGroups.test.ts` pins only the zero-legal-mode
case for that reason.

**Why it may not deserve its own issue.** The shortfall may be on purpose, for
a reading the code does not record. Check what the owner wants before changing
the validator, because the gate, the enumerator and the announcement all share it.
