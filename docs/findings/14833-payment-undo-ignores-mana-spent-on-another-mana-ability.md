---
title: Cancelling a payment untaps a source whose mana already paid another mana ability
discoveredBy: 14833
status: draft
confidence: medium
---

**What is wrong.** CR 734.1 lets a player reverse a mana ability unless its
mana was spent on another mana ability that wasn't reversed. The payment undo
routes untap every id in `tappedLandIds` and clamp the refund at 0, without
reading `manaCommitted`. So tapping a land for a cast, spending that mana on a
"{1}: Add {W}" ability (Farrelite Priest), then cancelling returns the land and
keeps the {W}.

**Evidence.** `reversePaymentTaps` and `untapSourceFromPayment`
(`convex/gre/paymentRollback.ts`), `untapForPayment` (`convex/game.ts`); only
`tapUntap` reads the flag. Read in review, not run. Doubling Cube is closed by
`commitTappedSources`, which drops the committed ids from the payment.

**Why it may not deserve its own issue.** The shipped UI offers no such ability
while a payment is open, so it takes a direct mutation call; it gains one mana.
