---
title: A mana-taxed must-attack creature is not required to attack an untaxed planeswalker
discoveredBy: 10746
status: draft
confidence: medium
---

**What is wrong.** CR 508.1d makes a creature whose attack costs something a
non-required attacker. A directed mana tax (Propaganda, Ghostly Prison,
Collective Restraint) only charges an attack on its controller (CR 506.2), so
when that player also controls a planeswalker or battle, the creature could
obey its "attacks each combat if able" requirement for free by attacking the
permanent — and the CR then requires it. `mustAttack` (`convex/gre/combat.ts`,
`attackIsTaxed`) answers "not required" whenever the player attack would be
taxed.

**Evidence.** `foldAttackRequirements` folds required creatures in with no
attack target, and an untargeted attacker attacks the player — the taxed
attack. Honouring the requirement would need the fold to pick an untaxed
attack target (and the Bot's enumeration and the wire flag to agree).

**Why it may not deserve its own issue.** It needs three cards at once (an
attacks-if-able creature, a directed mana tax, an opposing planeswalker or
battle); before issue #10746 the same board soft-locked the declaration.
