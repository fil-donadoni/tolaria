---
title: The Bot never activates a mana ability whose mana only its Effect Script knows
discoveredBy: 14833
status: draft
confidence: high
---

**What is wrong.** Doubling Cube ("{3}, {T}: Double the amount of each type of
unspent mana you have") is cast by the Bot, never activated: `enumerateMoves`
skips `useStack: false` abilities, and the mana planner reads a source's tap
options, of which a scripted ability declares none.

**Evidence.** `convex/gre/moves.ts` (the `useStack: false` skip);
`isScriptedTapManaAbility` in `convex/gre/constants.ts` names the shape;
`getManaTapOptionsDetailed` returns `[]` for it.

**Why it may not deserve its own issue.** One card in the corpus has this
shape, and no metagame deck in scope plays it.
