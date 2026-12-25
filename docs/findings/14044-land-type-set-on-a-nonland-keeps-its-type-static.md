---
title: A permanent turned into a basic land type keeps its own layer-4 static when it was no land before
discoveredBy: 14044
status: draft
confidence: medium
---

**What is wrong.** Song of the Dryads ("Enchanted permanent is a colorless
Forest land") on Ygra, Eater of All leaves the other creatures as Food
artifacts with the granted ability; on Enchanted Evening it leaves every
permanent an enchantment. The host's rules text is gone in layer 4 (CR 305.7),
so its own type-adding effect should not exist there (CR 613.8a).

**Evidence.** `destroysRulesTextOf` (`convex/gre/dependency.ts`) applies CR 305.7
only to a victim whose types include "Land", read before the same source's
`type-add` made it one. Seen on a board built from the compiled cards by the
review of issue #14044.

**Why it may not deserve its own issue.** The order-only half is small, but the
granted ability would still stay: layer 6 does not see a stripper that reaches a
grant's source and not its target, which is issue #3178. Fixing one without the
other leaves a stranger board than today's. Few cards print a layer-4 static, so
this may be a line on issue #3178.
