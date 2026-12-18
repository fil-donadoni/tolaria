---
title: Urza, Lord High Artificer's free-play ability can now be an Effect Script, though its comment says it cannot
discoveredBy: 13236
status: draft
confidence: medium
---

**What is wrong.** The `{5}` ability of Urza, Lord High Artificer
(`convex/cards/sets/mh1/blue.cards.ts`, clause 3 of the card comment and the
ability's own `NOT-DSL-migratable` note) is a `resolve()` closure. The comment
says no Op can exile the top card of a library with no target and no choice, and
then grant a cast from exile over it. Both Ops now exist: `exileTopOfLibrary`
with `bindAll`, and `grantCastFromExile`, whose bare picks ref takes "each card
an `exileTopOfLibrary` `bindAll` moved" (`convex/cards/types.ts`, the
`grantCastFromExile` doc). Issue #13236 rewrote the ability's `aiEffects` sketch
to exactly `libraryLook shuffle` → `exileTopOfLibrary` → `grantCastFromExile
{ withoutPayingManaCost, includesLand, window: "this-turn" }`, so the closure
and its shadow now say the same thing twice.

**Evidence.** The sketch in the same file, and Ugin, Eye of the Storms
(`tdm/colorless.cards.ts`), which ships the same grant as an Effect Script.
Elkin Bottle (`ice/colorless.cards.ts`) cites the same justification and may be
in the same position.

**Why it may not deserve its own issue.** Nothing is broken: the closure and the
sketch agree, and the Bot values the sketch. A migration only drops the duplicate
and the stale justification. It also moves a card through Guard C and the smoke
baseline, which may cost more than it saves. It could be a line on a DSL-
migration tracker instead.
