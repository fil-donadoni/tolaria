---
title: The smoke generator's $event subject builders ignore the Trigger Head's scope and filter
discoveredBy: 12277
status: draft
confidence: medium
---

**What is wrong.** `eventSubjectFor` (`convex/gre/effects/scenarioGenerator.ts`)
picks an `EVENT_SUBJECT_BUILDERS` row from the host's event types alone and
always seeds the same subject: an untapped, non-token filler creature the
caster controls. The head's scope ("an opponent controls") and filter
(`isToken`, `tapped`, a land or artifact type) are never read. So a script can
run green against a subject its head could never name.

**Evidence.** Securitron Squadron's `securitron-squadron-token-counter` (head
filter `{ types: ["Creature"], isToken: true }`) left the smoke baseline in the
PR for issue #12277 by running against the non-token filler. It is harmless
there because `counters` acts the same on a token. The `ATTACKERS_DECLARED` /
`BLOCKER_DECLARED` rows have the same blind spot for "a creature an opponent
controls attacks".

**Why it may not deserve its own issue.** Every card that runs today has a
creature-subject Op whose outcome does not depend on the head's narrowing. The
risk is latent: a future "whenever a land an opponent controls enters, destroy
it" would prove nothing. Fixing it means threading the head (or a derived
"filler satisfies the head" flag) through `abilityHost` and the smoke-site
helper.
