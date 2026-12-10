---
title: A cast-from-exile permission is not lowered, so the rebuild drops the cast — different-decision
discoveredBy: 12247
status: draft
confidence: medium
---

**What is wrong.** `lowerDecision` refuses `different-decision` when the live
position offers a cast of a card in exile that the rebuild does not:
`the Bot had "cast Pyretic Ritual [from exile]" and the rebuild does not`. The
permission that makes an exiled card castable (an impulse-draw "you may play it
this turn" grant) does not survive `specFromState` → `buildStateFromScenario`.

**Evidence.** Replaying `bvb:modern:mono-red-combo:domain-zoo:11365:100` on
the issue #12247 branch with PR #12248 merged in temporarily: decisions #135,
#137 and #139 each refuse with that sentence. They are the three
`different-decision` refusals left in that game once #182 (issue #12247) lowers.
Not checked: which grant the exiled Pyretic Ritual carried, and whether the
spec has a field for it.

**Why it may not deserve its own issue.** It may be one more row of an
existing "what the spec cannot carry" tracker for the synthetic-position census
(PR #12248, `docs/guides/playbook-synthetic.md`) rather than a standalone
ticket. The census that PR #12199's `sample --kind` enables will show how often
it happens.
