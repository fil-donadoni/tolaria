---
title: A trigger body opening "you create …" is refused behind every head
discoveredBy: 12684
status: draft
confidence: high
---

**What is wrong.** `Whenever you cast a spell, you create a 1/1 white Soldier
creature token.` compiles `unparsed` ("no slot consumed the line"), while the
same body without the redundant subject, `create a 1/1 …`, compiles `ready`.
The effect-clause grammar has no row for a leading "you" before `create`
(`you gain 1 life` is read; `you draw a card` is refused too). The corpus
holds 63 cards with `, you create `.

**Evidence.** Probed with `compileCard` on the head `whenever you cast a spell`
and on the new `spell-kicked` head: only the body differs between `ready` and
`unparsed`. It is why Saproling Infestation, the only corpus card with the
`spell-kicked` head, has no golden fixture and stays `unparsed` after issue
#12684 landed its head.

**Why it may not deserve its own issue.** It is a Grammar Cluster (`/grammar-rule`
over the "you <verb>" redundant-subject family, `create` and `draw` first), so a
ticket cut from `oracle:report` rank is the right route; a rule change here
moves up to 63 compile states and owes a graduation diff.
