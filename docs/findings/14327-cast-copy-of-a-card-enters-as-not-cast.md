---
title: A copy of a card that was cast enters as "not cast"
discoveredBy: 14327
status: triaged
issue: 14999
confidence: medium
---

**What is wrong.** CR 707.12: an effect may have a player CAST a copy of a card,
and that copy is a cast spell. `onCardCopyCast` (`convex/gre/castCopy.ts`) and
`onPreparedCopyCast` (`convex/gre/prepare.ts`) mark it `isCopy`, the mark of a
copy made on the stack, which CR 707.10 says was not cast. `castRecordOf`
(`convex/gre/state.ts`) reads that mark, so a permanent cast this way answers
"if it was cast" with no.

**Evidence.** By reading; not reproduced. The same line decided `wasCast` before
issue #14327.

**Why it may not deserve its own issue.** It needs a permanent card copied and
cast whose own text asks about its cast; no pair of playable cards is known.
