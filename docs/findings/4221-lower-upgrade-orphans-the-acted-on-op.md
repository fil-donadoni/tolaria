---
title: nestedIfs' structuredClone can orphan the op a later sentence's "that permanent" binds
discoveredBy: 4221
status: draft
confidence: low
---

**What is wrong.** The cross-sentence antecedent (`SentenceWalk.actedOn`, CR
608.2h) holds the acting Op **by reference**, so that a later sentence reading
"that permanent's mana value" can give it the `bind` that snapshots the object.
`lowerReplacement` lowers the replaced sentence with the ordinary walk, so
`walk.actedOn` survives the call and points at that sentence's Op, but
`nestedIfs` emits only `structuredClone(otherwise)` into each `else` branch. The
Op the walk is holding is therefore **not** the one in the emitted script: a
later `actedOn.op.bind = bind` writes the binding onto an orphan, and the `ref`
that reads it dangles.

**Evidence.** `nestedIfs` (`convex/oracle/lowerEffects.ts`, the clone) against
the walk's `actedOn` and `gatedSentence`, which restores by reference and is
therefore correct.

**Why it may not deserve its own issue.** Not reachable today, and it cannot
ship silently wrong if it becomes reachable. Thirteen texts with a later
sentence behind an "instead" were probed during the review of issue #14406, and
every one is refused upstream. And `validateEffectScript`
(`convex/gre/effects/validate.ts`) reports a dangling binding, so such a card
would land in `quarantine` rather than compile to a script that reads 0. It is a
latent trap for whoever next widens the conditional follow-up, not a defect in
the tree.
