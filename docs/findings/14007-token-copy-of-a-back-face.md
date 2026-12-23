---
title: A token copy of a permanent showing its back face is single-faced in the engine
discoveredBy: 14007
status: triaged
issue: 14093
confidence: high
---

**What is wrong.** CR 707.8a makes a token copy of a double-faced permanent
double-faced, with both faces. When the copied permanent is showing its BACK
face, `applyCopy` copies only the synthesized back-face definition, so the token
has no other face. A token copy of a nightbound creature stays on that face when
it becomes day (CR 702.145f), and an instruction to transform it does nothing.

**Evidence.** `convex/gre/transform.ts` `isDoubleFacedPermanent` reads
`transformedFrom` and the current definition; the token has neither a
`transformedFrom` nor a `backFace`. Probe: copy a werewolf at night, make it day;
the original turns back to its front face, the token does not.

**Why it may not deserve its own issue.** It predates daybound and needs a token
copier plus a transformed source. The same change should serve every transforming
card, so it belongs with the copy work rather than with one keyword.
