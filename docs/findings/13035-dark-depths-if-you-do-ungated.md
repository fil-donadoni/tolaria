---
title: Dark Depths creates Marit Lage even when it was not sacrificed
discoveredBy: 13035
status: draft
confidence: medium
---

**What is wrong.** Dark Depths reads "sacrifice it. If you do, create Marit
Lage". Its Effect Script (`convex/cards/sets/csp/colorless.cards.ts`,
`dark-depths-marit-lage`) runs `sacrifice $source` then `createToken`
unconditionally. When Dark Depths has left the battlefield before the trigger
resolves (bounced or exiled in response), the sacrifice does nothing and the
token is still created.

**Evidence.** The body has no `if` around `createToken`. Before issue #13035 the
card's comment claimed the state re-check kept this safe, but it never did: the
re-check read the departed source's last known information (`top.sourceLki`,
`convex/gre/state.ts`, the intervening-if block), which still had no ice
counters, so the trigger resolved and made the token. Issue #13035 removed the
re-check (CR 603.8 has none) and left this path unchanged.

**Why it may not deserve its own issue.** It may belong with a general
"if you do" after `sacrifice` (a condition that reads whether the sacrifice
happened), which other cards share. In that case it is one line on that work,
not a ticket for this card.
