---
title: Sleight of Mind and Magical Hack still pick their words at cast time, beside a DSL Op that picks them on resolution
discoveredBy: 2763
status: draft
confidence: medium
---

**What is wrong.** Both Alpha text-changers are still `resolve()` closures
(`convex/cards/sets/lea/blue.cards.ts`, `magicalHackMode` / `sleightOfMindMode`).
The REPLACEMENT word is a card-level `modes` pick, chosen as the spell is cast.
The REPLACED word is never chosen: the closure takes the first word present that
differs from the pick. On a target whose text uses two colour words, or two
land types, the caster cannot pick which one changes. The `addTextChange` Op
(issue #2763) makes both picks on resolution, and the grammar now compiles both
cards to it (`data/oracle-compiled.json`, state `ready`). The hand-written cards
and their compiled twins differ, so the two are listed in
`data/gold-incomparable.json`.

**Evidence.** `lea/blue.cards.ts` `present.find((t) => t !== toType) ?? present[0]`
in both closures. The Bot reads the cast-time modes through
`convex/gre/moves.ts` (the "as-enters colour / land-type modes" comment near
line 4563). The two cards' tests set `chosenModeIds` directly
(`lea/__tests__/blue.test.ts`, `castSleight` / `castMagicalHack`), and so do
`sourceColorGuard.test.ts` and `keywordRelevance.bot.test.ts`.

The same files cite CR 612.6 / 612.7 for "timestamp order" and "ends on a zone
change" (`lea/blue.cards.ts`, both card comments). Printed, those rules are about Volrath's Shapeshifter and
Spy Kit. The order is CR 613.7 and the zone change is CR 400.7.

**Why it may not deserve its own issue.** Migrating moves the Bot's cast-time
handling for these two cards to the resolution-time `option-pick` path. That is
a Bot behaviour change, which owes a `must` blade entry. The wrong-word case
needs a target whose text uses two words of one family, and Alpha has almost
none. A line on an Ops or migration umbrella may be enough.
