---
title: The Bot announces an open-ended permanent or player target group at its minimum only
discoveredBy: 14431
status: draft
confidence: medium
---

**What is wrong.** `targetCount` (`convex/gre/moves.ts`) resolves a count with
no maximum (`{ min }`, "any number of target …") to `max = min`, so
`enumerateTargetTuples` offers one announcement size: the minimum. Issue #14431
widened this for spell groups only (`isOpenEndedSpellGroup`). An open-ended
group of permanents or players is still announced with exactly `min` targets.

**Evidence.** Before issue #14431, Mindbreak Trap (`{ type: "spell", count: {
min: 0 } }`) got the empty announcement alone, which dominance pruned as a
no-op, so `bot:reach` read `ignored`, `never-chosen`. The same reading still
applies to the hand-written Fireball (`lea/red.cards.ts`, `{ min: 1 }`, not
divided: it always hits one target), Sylvan Paradise and Touch of Darkness
(`leg/`, `{ min: 1 }`), and Sway of Illusion (`inv/blue.cards.ts`, `{ min: 0 }`:
it only ever draws). Those cards are still played, since the minimum
announcement does something, so `bot:reach` cannot see the gap.

**Why the spell fix was not widened.** A stack holds a few spells, so every
subset is a short move list. A battlefield group's subsets grow as 2^n, capped
by `MAX_COMBINATIONS`, and they would change how Fireball is played and what
the search costs. That needs its own blade entries and a refit, not a side
change in a card issue.

**Why it may not deserve its own issue.** It is a strength gap, not a freeze.
The Bot plays every affected card. It would only pick better multi-target
announcements.
