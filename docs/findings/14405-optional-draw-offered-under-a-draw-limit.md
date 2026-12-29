---
title: "You may draw a card" can be accepted by a player who can't draw
discoveredBy: 14405
status: triaged
issue: 15194
confidence: high
---

**What is wrong.** CR 121.3 lets a player choose an optional draw from an empty
library, but not while an effect says they can't draw. A `mayPay` with no cost
is offered and accepted whatever the board says.

**Evidence.** With Narset, Parter of Veils out and one card already drawn this
turn, a compiled "you may draw a card. If you do, discard a card" (Smuggler's
Copter) accepts yes, draws nothing and then asks for the discard.

**Why it may not deserve its own issue.** The player can say no, and only a draw
limit exposes it. A fix is one affordability check on the cost-free offer.
