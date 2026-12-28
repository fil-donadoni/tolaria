---
title: Three this-turn delayed timings are special cases of this-turn-whenever
discoveredBy: 14342
status: draft
confidence: high
---

**What is wrong.** `this-turn-whenever` fires on any Trigger Head, so three
older timings restate one head each: `this-turn-creature-blocks` (no card left:
Battle Cry moved), `this-turn-creature-deals-combat-damage-to-player` (Forth
Eorlingas!) and `this-turn-you-attack` (Dalkovan Encampment).

**Evidence.** `convex/gre/triggers.ts` holds one scan block per timing;
`DelayedTriggerTiming` in `convex/cards/types.ts` one member per timing.

**Why it may not deserve its own issue.** Nothing misbehaves. Forth Eorlingas!
needs the "to one or more players" head read first, and Dalkovan Encampment the
sentence after its trigger, so each leaves with the rule that reads its card.
