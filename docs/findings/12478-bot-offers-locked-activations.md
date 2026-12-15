---
title: The Bot offers non-mana activations under a can't-activate lock
discoveredBy: 12478
status: draft
confidence: high
---

**What is wrong.** `enumerateAbilityMoves` (`convex/gre/moves.ts`) offers a
non-mana activated ability to a player listed in
`GameState.cannotActivateAbilitiesThisTurn` (Abeyance, CR 602.5). The server
refuses that move (`convex/gre/activation.ts`, the `cannotActivateAbilitiesThisTurn`
check), so the Bot can choose an activation that cannot happen.

**Evidence.** `verdictPlayerRestrictionsLowering.bot.test.ts`: on a board
with Mogg Fanatic and `cannotActivateAbilitiesThisTurn = [bot]`,
`candidateMoves` still lists `activate Mogg Fanatic → …`. Nothing in
`convex/gre/moves.ts` reads the field; its only lock check on activations is
the split-second one in `enumerateGrantedAbilityMoves`.

**Why it may not deserve its own issue.** Abeyance is the one card that
writes the lock, so the gap costs the Bot at most one wasted pick per Abeyance
turn.
