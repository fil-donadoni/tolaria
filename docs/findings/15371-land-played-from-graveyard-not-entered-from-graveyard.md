---
title: A land played from a graveyard does not record that it entered from a graveyard
discoveredBy: 15371
status: draft
confidence: medium
---

**What is wrong.** `settleEnteredLand` (`convex/gre/playLand.ts`) emits
`PERMANENT_ENTERED` with `{ wasPlayed: true }` only. The graveyard play path
(`applyPlayLandFromGraveyard`, a play-from-graveyard permission) reaches it too, so the
entry never carries `enteredFromGraveyard`. A land creature played from your
graveyard (Dryad Arbor under such a permission) entered the battlefield from your
graveyard, but neither "if they entered or were cast from a
graveyard" (Twilight Diviner) nor "if it entered from your graveyard" (Prized
Amalgam) sees it.

**Evidence.** `convex/gre/playLand.ts` calls `emitPermanentEntered(state, card, {
wasPlayed: true })`, and every `settleEnteredLand` caller shares that call,
whatever the source zone. Found by the issue #15371 review.

**Why it may not deserve its own issue.** It needs a land creature, a way to
play lands from a graveyard, and a graveyard-entry watcher all at once. No deck
in the pool puts those together today.
