---
title: The Bot reads a typed graveyard count as a count of any card
discoveredBy: 15070
status: draft
confidence: medium
---

**What is wrong.** A `graveyard-count` trigger condition can now carry `types`
or `subtypes` ("if there are three or more creature cards in your graveyard"),
but the Bot's capability rules still class every `graveyard-count` as a count of
any card (`ANY_CARD_CONDITIONS`, `convex/gre/ai/capabilities/rules/reads.ts`;
`GRAVEYARD_COUNTS`, `convex/gre/ai/capabilities/rules/inGraveyard.ts`).

**Evidence.** Gixian Skullflayer and Gaea's Courser compile to
`{ kind: "graveyard-count", atLeast: 3, types: ["Creature"] }`; the rule reads
only the kind, so a land card in the graveyard looks like it fills the
condition. A trigger-side "Descend 4 —" head is also not checked against the
count it heads (the static side's `abilityWordNames` does it); every corpus
line matches today.

**Why it may not deserve its own issue.** Valuation only: no outcome is wrong,
and the graduates read `played` in the compile's bot-reach sweep. It may be a
line on the capability-rules tracker rather than a ticket.
