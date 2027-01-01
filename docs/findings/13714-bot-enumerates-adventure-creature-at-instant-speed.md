---
title: The Bot is offered the creature half of an adventurer card at instant speed
discoveredBy: 13714
status: draft
confidence: high
---

**What is wrong.** With Bonecrusher Giant in hand (or on top of the library
under Bolas's Citadel) and priority in the opponent's declare blockers step, the
move enumerator lists both the Adventure (an instant, legal) and the printed
creature cast (not legal: no flash, not its controller's main phase).
`getLegalActions` (`convex/gre/rules.ts`) answers for the whole card, true when
either half is castable, and `enumerateCastMoves` (`convex/gre/moves.ts`) does
not ask `castTimingBaseLegal` again for the half each move announces. The live
cast does ask it per half (`convex/game.ts`, the CR 716.3a gate in
`announceCast`) and refuses, so the Bot searches lines that cannot happen and may
choose a move the game rejects.

**Evidence.** Two positions built through `judgePositionOf` for the review of
issue #13714 print "cast Bonecrusher Giant" among the legal moves in the
opponent's combat. The refusal was read in the code, not run.

**Why it may not deserve its own issue.** It is one filter in the enumerator, the
twin of the library-top `licensed` filter already there. The same question holds
for a split card whose halves have different speeds.
