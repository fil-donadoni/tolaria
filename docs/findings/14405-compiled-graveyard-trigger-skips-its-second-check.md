---
title: A compiled "if this card is in your graveyard" trigger is not checked again on resolution
discoveredBy: 14405
status: triaged
issue: 15193
confidence: high
---

**What is wrong.** CR 603.4 checks an intervening "if" twice, as the ability
triggers and as it resolves. The compiled trigger of a card that works from the
graveyard carries only the zone it triggers from: no `condition` is emitted for
"if this card is in your graveyard", so the second check never happens.

**Evidence.** Two Ichorids in one graveyard: the first trigger exiles the second
card, whose own trigger still resolves, offers the payment and exiles another
black creature card for nothing. The card itself correctly stays in exile.
Genesis and Gigapede compile the same way.

**Why it may not deserve its own issue.** The player can decline the useless
payment, and only three compiled cards have the gap. The hand-written cards of
the same shape are correct: they declare the `self-in-graveyard` condition,
which the lowering could emit too.
