---
title: autoTapForPayment passes Convex's 1 s limit in production
discoveredBy: 15273
status: triaged
issue: 15345
confidence: high
---

**What is wrong.** Auto-tapping for a payment can fail with a server error: the
mutation runs past the 1 s a Convex function may compute for.

**Evidence.** Production log of 2026-12-29 (Europe/Rome):
`game:autoTapForPayment` `Function execution timed out (maximum duration: 1s)`
at 23:18:27, 23:18:30 and 23:18:34, after two runs that ended just under the
limit (970 ms at 23:16:21, 911 ms at 23:18:08). The board was not read, and
nothing was measured locally.

**Why it may not deserve its own issue.** One game, one evening: the three
failures may be one payment retried on an unusual board. Read that board first.
