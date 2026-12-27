---
title: '"target Griffin" compiles to a creature target, so a noncreature Kindred permanent cannot be chosen'
discoveredBy: 14346
status: draft
confidence: medium
---

**What is wrong.** "Target <creature type>" means any permanent of that subtype
(CR 109.2), and a Kindred artifact or enchantment has creature types without
being a creature (CR 308.2). The grammar reads "Untap target Griffin" and
"Destroy target Goblin" as `{ type: "Creature", subtypeFilter: [...] }`, so such
a permanent is never a legal target.

**Evidence.** Compile either text: the requirement carries `type: "Creature"`.
Griffin Canyon prints the difference ("Untap target Griffin. If it's a creature,
it gets +1/+1 until end of turn."); issue #14346 refuses that card rather than
compile a condition that is always true.

**Why it may not deserve its own issue.** Few games hold a noncreature Kindred
permanent next to a spell that targets by creature type. Widening the type would
move the definition of every card that prints "target <creature type>".
