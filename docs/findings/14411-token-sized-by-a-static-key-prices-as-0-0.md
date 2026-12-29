---
title: The Bot prices the creation of a token sized by a static key as a 0/0
discoveredBy: 14411
status: draft
confidence: medium
---

**What is wrong.** A token whose power and toughness are a quoted count ("This
token's power and toughness are each equal to …") carries 0/0 on its spec and
the count in `staticEffectKeys`. The `createToken` valuer reads only
`spec.power` and `spec.toughness`, so the card in hand is priced as if it made a
0/0, whatever the count is. Once the token is on the battlefield its effective
size is read correctly.

**Evidence.** `createToken` in `convex/gre/ai/opValuers.ts`. Seize the Storm
with six instants in the graveyard is valued as a 0/0 with trample.

**Why it may not deserve its own issue.** Few cards print it, and the Bot still
casts Seize the Storm, Vernal Sovereign, Kalonian Twingrove and Hallowed
Haunting in the reach scenario (`botReach: "played"`). It affects the order of
the Bot's plays, not the rules.
