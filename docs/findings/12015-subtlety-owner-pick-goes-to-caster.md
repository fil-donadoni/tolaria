---
title: Subtlety asks the target spell's caster, not its owner, which end of the library
discoveredBy: 12015
status: draft
confidence: high
---

**What is wrong.** The printed text gives the top-or-bottom choice to the
spell's owner. `subtlety-etb` names `{ controllerOf: { target: 0 } }`, which
reads the stack item's `castById`. The two differ for a spell cast out of
another player's zone; the card still reaches its owner's library.

**Evidence.** `EffectPlayerRef`'s `ownerOf` reads the battlefield only
(`SpellContext.getOwnerId`, `convex/gre/state.ts`), so no ref names a stack
object's owner. The closure the Effect Script replaced did the same with
`ctx.getController`.

**Why it may not deserve its own issue.** It needs a spell cast with another
player's card while Subtlety answers it. The fix is `ownerOf` reading a stack
object, which the first card to need it elsewhere would also bring.
