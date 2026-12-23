---
title: A daybound creature entering under "loses all abilities" still enters back face up at night
discoveredBy: 14007
status: triaged
issue: 14094
confidence: medium
---

**What is wrong.** CR 614.12 reads an entering permanent's own replacement
effects taking into account the continuous effects that would already apply to it.
Under Humility a daybound creature would have no daybound, so at night it should
enter front face up.

**Evidence.** `convex/gre/dayNight.ts` `enterNightFaceUp` reads the card's own
`staticAbilities`, before any static on the battlefield is applied to it. Found by
reading; not run.

**Why it may not deserve its own issue.** It needs night, a daybound card and an
ability-stripping static together; it is a line on any future entry look-ahead
work for CR 614.12.
