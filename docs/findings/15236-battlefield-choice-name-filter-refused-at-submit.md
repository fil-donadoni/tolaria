---
title: A battlefield choice filtered by name is refused at submit, since the permanent view carries no name
discoveredBy: 15236
status: draft
confidence: medium
---

**What is wrong.** A `choice(zone: "battlefield")` whose `filter` has a `name`
puts that name on the pending choice's `PermanentFilter`. The submit check
(`assertZonePickLegal`) matches each pick against `effectivePermanentView`, and
that view never sets `name`. `matchesPermanentFilter` then fails closed on the
name, so every pick the choice offered is refused with "Card does not match the
required filter".

**Evidence.** `convex/gre/permanentView.ts` `effectivePermanentView` fills in
colours, the turn flags, mana value and P/T, but not `name`.
`convex/cards/filters.ts` compares `card.name !== filter.name`.
`convex/gre/pendingChoiceSubmitHandlers.ts` `assertZonePickLegal` runs that
match on the view. Seen while writing a test for issue #15236: a script that
chose a permanent sharing a bound card's name could not be answered.

**Why it may not deserve its own issue.** It may be that no shipped card builds
a name-filtered battlefield choice. `forEach { set: "permanents" }` and
`count` read names through `getBattlefieldIds`, which does fill them in. First
grep the catalogue for a `choose-permanents` with a `name` filter: if none
exists, the fix (set `name` in the view) waits for the first card that needs it.
