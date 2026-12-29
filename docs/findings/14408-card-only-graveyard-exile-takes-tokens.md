---
title: Two "a card would be put into a graveyard" replacements also exile tokens
discoveredBy: 14408
status: draft
confidence: high
---

**What is wrong.** A token is not a card (CR 108.2b), so a replacement that
says "if a card would be put into … graveyard" leaves a dying token alone: it
reaches the graveyard and its "dies" triggers fire. Two shipped replacements
do not ask whether the object is a token, and exile it.

**Evidence.**

- Dauthi Voidwalker (`convex/cards/sets/mh2/black.cards.ts`, replacement
  `dauthi-voidwalker-void-exile`): `appliesTo` reads only the owner.
- The turn-scoped grant `graveyardBoundRedirectThisTurn` ("If a card would be
  put into your graveyard from anywhere this turn, exile that card instead",
  Yawgmoth's Will): `GraveyardBoundRedirectGrant`
  (`convex/gre/state/declarations.ts`) carries only an owner, and its
  application in `convex/gre/replacements.ts` never reads `event.isToken`.

The event already carries `isToken`; Valgavoth, Terror Eater and the compiled
`cardsOnly` scope (Leyline of the Void) read it.

**Why it may not deserve its own issue.** One condition on each of the two
sites plus a test closes it, and it shows only when a token with a "dies"
watcher dies beside one of these effects.
