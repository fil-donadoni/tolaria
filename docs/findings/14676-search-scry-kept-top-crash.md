---
title: The Bot's search throws "not in kept top of library" on a scry / surveil in a Bloomburrow game
discoveredBy: 14676
status: draft
confidence: medium
---

**What is wrong.** One of 16 headless Bot against Bot games with drafted
Bloomburrow decks ended in `search-error`: `Card 5 not in kept top of library`.
The throw is `orderTop`'s resume path (`convex/gre/state.ts`, the
`storedTop.map` that rebuilds the kept order), reached from the `scryReorder` Op
inside a search rollout. The kept ids stored at submit time are no longer the top
of the library when the item resumes.

**Evidence.** Reproduced twice, same seed: `runFullDraftLab(2, ["blb", "blb",
"blb"])`, the Auto-Built decks of seats 6 and 7,
`createInitialGameState(…, 206)`, `runHeadlessGame(…, 206)` at 8 iterations; it
throws on turn 10, ply 186. The cards in those decks that carry the Op are
Gossip's Talent, Carrot Cake, Lilypad Village and Mind Drill Assailant; which one
was resolving was not established. `gre/libraryKnownRuns.ts` and
`gre/ai/choiceCandidates.ts` both name the same message for earlier causes.

**Why it may not deserve its own issue.** It was seen in the headless harness
only, once in 16 games, and never in the live app. If the cause is the rollout's
library determinization, it is a line on whatever issue owns that.
