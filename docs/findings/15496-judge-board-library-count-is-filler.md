---
title: The board a judge reads always shows the filler library, 53 or 33 cards, never the count in play
discoveredBy: 15496
status: draft
confidence: high
---

**What is wrong.** A position taken from a game does not state its library size,
so the board rendered for a language-model judge prints the scenario builder's
filler. Late in a game the number is impossible: a 40-card deck still reads
"Library: 53 cards" on any turn. Any decision about decking, or about
whether an extra draw is good, is judged on a false fact.

**Evidence.** `convex/gre/ai/verdicts/judgeBoard.ts` prints
`player.library.count`, and `judgePositionOf` (`judgePositions.ts`) renders the
state of `buildVerdictState` without `withRebuiltLibraries`
(`convex/gre/ai/playbook/rebuiltLibrary.ts`), which the Generated Vector of the
same entry does use (issue #13934). Of the 294 positions rendered for issue
#15496, 285 read 53 and 9 read 33, for both seats.

**Why it may not deserve its own issue.** Readers can count the visible cards
against the decklist, and several did. It matters only where the library is nearly
empty. It should be fixed before the next round of judging, in the same place as
the sibling finding on two-faced cards.
