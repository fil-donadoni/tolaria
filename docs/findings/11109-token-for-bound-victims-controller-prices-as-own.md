---
title: A token created for a bound victim's controller or owner still prices as the caster's own
discoveredBy: 11109
status: draft
confidence: medium
---

**What is wrong.** Issue #11109 signs `createToken` / `createTokenCopy` by
recipient (`tokenRecipientSign`, `convex/gre/ai/opValuers.ts`, CR 111.2): a
token made under `"opponent"` or `{ controllerOf: … }` now prices as the
caster's loss. A recipient written as a binding ref — the controller or owner of
an object the script itself removed — still reads as the caster: the
context-free `isSelf` answers `true` for every `{ ref }` shape
(`convex/gre/ai/grounding.ts`, "$source etc."), and the pre-cast
`candidateValue.ts` resolver answers `true` for everything but the two literals.

**Evidence.** The catalogue census at 1b138f0ce (`createToken` /
`createTokenCopy` with `controller !== "controller"`): Get Lost
(`{ ref: "$c.controller" }`, "its controller creates two Map tokens") and
Skyclave Apparition (`{ ref: "$exiled.owner" }`, the exiled card's owner gets
the X/X Illusion). Both give the token to the player whose permanent the script
answered, and both price it as the caster's gain, so their held value is
overstated by the token, the shape that kept Strix Serenade in hand.

**Why it may not deserve its own issue.** Both cards measure `played` in the
Bot-play sweep today: the overstatement inflates the hand term but has not
been seen to cost a decision. Fixing it means reading a binding's owner off the
Op that bound it (an `exile` / `destroy` of an announced target is the
opponent's, a `$source` is the caster's), which is the
`ownPermanentBoundBy` / `withBindingsOf` walk, not the token valuer.
