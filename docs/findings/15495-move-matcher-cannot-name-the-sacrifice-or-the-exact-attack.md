---
title: MoveMatcher cannot name the permanent sacrificed or an exact set of attackers
discoveredBy: 15495
status: draft
confidence: high
---

**What is wrong.** A `MoveMatcher` is partial. It cannot say "activate this
outlet sacrificing that creature", nor "attack with exactly these creatures":
the same matcher also accepts the outlet sacrificing another permanent, and a
wider attack.

**Evidence.** `convex/gre/ai/blade/types.ts`, `MoveMatcher`: `card` and `cards`
match when the named cards are among the acting ones ("extra cards are
allowed"), and no field names a sacrificed permanent. Twelve of the 544 lessons
read in issue #15495 needed one of the two. Their exact right moves were
written into the store by hand, and a rebuild from the rule files widens them
again.

**Why it may not deserve its own issue.** No `must` entry is known to be wrong
because of it. If issue #15498 writes lessons of these two shapes, it is a line
there: an optional `sacrificed` name and an `exact` flag.
