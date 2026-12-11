---
title: A sacrifice mana ability tapped at a cast payment does not arm its delayed-trigger rider
discoveredBy: 12203
status: draft
confidence: high
---

**What is wrong.** Barbed Sextant ("{1}, {T}, Sacrifice this artifact: Add one
mana of any color. Draw a card at the beginning of the next turn's upkeep.")
arms its next-upkeep draw (`armsDelayedTriggerOnTap`, CR 603.7a) when it is
tapped at priority (`tapUntap`), and when its activation parks on
`commitNonStackActivation`. Tapped while paying a spell's cost
(`tapSourceIntoPayment`'s choice branch), the rider runs only when the source
is NOT sacrificed (`if (!isSacrifice) armDelayedTriggerOnTap(…)`). The source
is always sacrificed, so the draw is lost.

**Evidence.** `convex/game.ts`, `tapSourceIntoPayment`'s choice branch: the
`!isSacrifice` gate in front of `armDelayedTriggerOnTap`. The fixed branch has
the same gate (it arms only in the non-sacrifice `else`). In a catalogue census,
Barbed Sextant is the only mana ability that combines a sacrifice cost with the
rider.

**Why it may not deserve its own issue.** One card reaches it. The fix is one
condition, but it needs its own test through `tapForPayment` and a check that
Rainbow Vale's control-change rider (no sacrifice) keeps its behaviour.
