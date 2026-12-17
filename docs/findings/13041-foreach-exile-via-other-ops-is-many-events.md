---
title: A forEach that exiles each member through an Op other than exile/destroy still makes one exile event per member
discoveredBy: 13041
status: draft
confidence: medium
---

**What is wrong.** `execForEach` (`convex/gre/effects/interpreter.ts`) opens one
exile batch (`SpellContext.asOneExileEvent`) only when its body destroys or
exiles `$each` (`sweepsEachMember`). A body that exiles each member through
another Op — `airbend` (Appa, `convex/cards/sets/tla/white.cards.ts:190`) and a
handful of other `forEach` bodies in `convex/cards/sets` — still reports one
`CARDS_EXILED` per member, so a "whenever one or more cards are put into
exile" watcher (Ketramose) triggers once per card (CR 603.2c).

**Evidence.** The review of issue #13041 counted six such bodies; none was
measured against a watcher.

**Fix.** Widen `sweepsEachMember` to the exiling Ops whose single instruction
covers the whole set, case by case — an Op whose own text is "for each … exile
it" is one event, an Op that asks per member may not be.

**Why it may not deserve its own issue.** Each case needs its own reading of
whether the instruction is one event, and the watchers are few.
