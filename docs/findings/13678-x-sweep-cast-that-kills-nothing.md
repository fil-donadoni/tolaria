---
title: The Bot casts an X damage sweep at an X that kills nothing, on a material tie
discoveredBy: 13678
status: draft
confidence: medium
---

**What is wrong.** The Bot holds Earthquake with four 2/2s of its own and
two flyers on the opponent's side, four Mountains. In 12 of 20 wide seeds it
casts Earthquake at X = 1 (two Mountains): no creature dies, each player
takes 1, the card is gone. The deciding mechanism is `material-tiebreak`:
the X = 1 cast and holding tie, and the tie breaks toward the cast.

**Evidence.** `bun run blade:probe` on the issue #13678 entry with
`Grizzly Bears` ×4 in place of `Llanowar Elves` ×4 at the sha of
PR for issue #13678: `robustness: WRONG`, `12/20 at 1×`, every red
`cast-spell cards=[Earthquake] taps=[Mountain, Mountain] [material-tiebreak]`.
With 1/1s (the committed entry) the cast is never chosen, 20/20.

**Why it may not deserve its own issue.** It is a waste of a card, not a
one-sided wipe; it matters only if a held sweeper's option value should
outweigh 1 damage to each side. It may belong with the hand-floor work on
`resolve()` cards with `aiEffects` (a held sweeper read at no worth).
