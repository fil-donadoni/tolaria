---
title: The X picker offers values a mana-value-bounded library permission refuses
discoveredBy: 14039
status: draft
confidence: medium
---

**What is wrong.** Glarb, Calamity's Augur licenses "spells with mana value 4
or greater" off the library top. With an {X}{G} card there, the cast is offered
(some X qualifies), but nothing tells the client the smallest X that does: a
player who picks X = 1 gets the server's "No permission lets you cast that
spell from your library". The Bot is not affected (`moves.ts` drops those X).

**Evidence.** `libraryTopCastGrant(…, chosenX)` in `convex/gre/rules.ts` is asked
with the announced X only by `announceCast` and the enumerator; no projected
field carries the floor.

**Why it may not deserve its own issue.** No illegal state, only a late refusal,
for one card and only with an {X} spell on top.
