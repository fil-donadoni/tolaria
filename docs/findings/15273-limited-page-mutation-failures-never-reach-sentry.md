---
title: A server error on the Limited event page never reaches Sentry
discoveredBy: 15273
status: triaged
issue: 15346
confidence: medium
---

**What is wrong.** The event page catches every failed mutation and only shows
it (`runMutation`, `src/components/limited/limited-event-detail.tsx`), so a
timeout there is visible to the player and to nobody else.

**Evidence.** The two `leaveLimitedEvent` timeouts of issue #15273 left no
Sentry error; they were found in the Convex production log.

**Why it may not deserve its own issue.** Expected refusals ("this event has
already started") go through the same catch and must stay out of Sentry, and the
Convex log does hold the failure for a while. It may be a line on a wider
decision about reporting unexpected mutation errors from every page.
