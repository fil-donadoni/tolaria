---
title: triggers:migrate proves a closure equivalent when its literal never appears in the corpus
discoveredBy: 12707
status: draft
confidence: high
---

**What is wrong.** The codemod's equivalence proof (`scripts/lib/trigger-migrate/`)
runs both the closure and the candidate head over a fixed event corpus. A
closure that tests a literal value the corpus never produces cannot be told
apart from a head that does not test it at all, so the codemod writes the head
without the test and reports 0 disagreements.

**Evidence.** Venom (`convex/cards/sets/drk/green.cards.ts`) read
`!event.blockerSubtypes.includes("Wall")`. `corpus.ts:74` varies subtypes over
`[], ["Goblin"], ["Forest"], ["Aura"]` only, so the codemod wrote
`{ kind: "becomes-blocked", scope: "host", perPair: true }` with no
`objectFilter`. It printed 0 disagreements. Only the card's own Wall test
(`drk/__tests__/green.test.ts`, "does NOT trigger against a Wall") caught the
lost filter. The "unvaried read" refusal fires on a field the corpus never
varies, not on a literal the corpus never reaches.

**Fix shape.** Before proving a closure, seed the corpus with every string and
number literal found in the closure's source (here `"Wall"`), or refuse a
closure whose compared literals are absent from the corpus's values for that
field.

**Why it may not deserve its own issue.** Only the remaining migration batches
can hit it, and a card with its own test catches it. A batch whose card has no
such test would ship the lost filter silently, though.
