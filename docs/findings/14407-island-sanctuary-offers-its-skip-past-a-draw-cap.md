---
title: Island Sanctuary still offers its skip when the draw can't happen
discoveredBy: 14407
status: draft
confidence: medium
---

**What is wrong.** p2 controls Leovold, Emissary of Trest; p1 controls Island
Sanctuary and has already drawn a card this turn (in upkeep, say). In p1's draw
step the draw can't happen, so there is nothing to skip (CR 614.17c). The engine
still asks "Skip the draw / Draw a card", and skipping gives the protection from
attackers.

**Evidence.** `convex/cards/sets/lea/white.cards.ts` (Island Sanctuary) sets
`drawStepReplacement` and asks through a draw-step trigger with an
`optionChoice`. It never reaches `planDrawStep` (`convex/gre/state.ts`), where the
`draw-count-cap` is read. `canDrawCards` (`convex/gre/drawCaps.ts`) is the
question to ask before the choice.

**Why it may not deserve its own issue.** It is one card, it was the same under
the old Leovold, and it needs a draw before the draw step under an opponent's cap.
