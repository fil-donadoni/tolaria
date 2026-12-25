---
title: The Bot splits Phyrexian mana without the life a permission also charges
discoveredBy: 14039
status: draft
confidence: medium
---

**What is wrong.** Under a graveyard permission that costs life (Festival of
Embers), the enumerator picks the Phyrexian mana/life split against the whole
life total, then the permission's life is added. A Dismember-shaped spell at 4
life with a 1-life permission is split as 4 life, owes 5 and is dropped, so the
Bot never sees the legal split that pays one pip with mana.

**Evidence.** `withPermissionCostLegs` in `convex/gre/moves.ts` adds
`permissionAdditionalLife` after the split is chosen.

**Why it may not deserve its own issue.** A missed play at very low life, never
an illegal Move.
