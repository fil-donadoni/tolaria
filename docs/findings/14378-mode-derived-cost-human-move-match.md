---
title: A human cast with a mode-derived cost never matches the Bot's own move
discoveredBy: 14378
status: draft
confidence: medium
---

**What is wrong.** The client announces an escalate or spree cast with its
modes alone: `announceCast` writes the payments from them. The Bot's executor
sends the same cast with `kickerPayments` filled in. `foldDecisionCalls`
(`src/lib/ai/human-move-match.ts`) keeps that field, so the two calls compare
unequal and the human's play is not recognised.

**Evidence.** Reading only (review of issue #14378), no failing run:
`src/lib/ai/executor.ts` forwards `move.kickerPayments`, and
`withModeDerivedPayments` (`convex/gre/kicker.ts`) fills it in the enumerator.
The effect is a decision missing from Verdict Proposals and a search tree not
reused; no wrong play.

**Why it may not deserve its own issue.** It fails safe, escalate had it
already, and only a handful of cards have a mode-derived cost.
