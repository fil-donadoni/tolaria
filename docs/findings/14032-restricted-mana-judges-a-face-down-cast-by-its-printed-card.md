---
title: Restricted mana judges a face-down cast by its printed card
discoveredBy: 14032
status: draft
confidence: medium
---

**What is wrong.** A spell cast face down is a 2/2 creature spell with no name,
no colour, no subtypes and no mana cost (CR 702.37c). The spend restrictions of
CR 106.6 that read more than the card type are judged on the PRINTED card
instead, so mana that may be spent only on "creature spells with mana value 4 or
greater" (Helga, Skittish Seer) pays the {3} of a face-down Exalted Angel, and
the `legendary-spell` and `chosen-type-creature-spell` restrictions read the
hidden card the same way.

**Evidence.** Every payment site builds its subject from the card's definition:
`spellRestrictionSubject(cardDef)` in `convex/game.ts` (`tryAutoCommitPendingCast`,
`announceCast`, the auto-tap plan), `convex/gre/activation.ts`,
`convex/gre/moves.ts`, `convex/gre/rules.ts` and `payCastManaCost` in
`convex/gre/state.ts`. The cost modifiers already have the right view for this,
`faceDownCastView` (`convex/gre/morph.ts`); the restriction subject never asks
for it. Read, not reproduced in a game.

**Why it may not deserve its own issue.** It needs a morph card and a
restricted mana source in one deck, and it errs towards allowing the payment.
It predates issue #14032, which added a fourth restriction with the same reach.
