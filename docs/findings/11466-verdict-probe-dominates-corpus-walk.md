---
title: The settled 1-ply probe is ~92% of a verdict's Eval Pairs cost, so every corpus walk grows with it
discoveredBy: 11466
status: draft
confidence: medium
---

**What is wrong.** A whole-corpus verdict walk (`collectVerdictReport` →
`evalPairsOf`) spends almost all its time in the settled 1-ply probe
(`candidateSettledState` → `policyProbeState`), not in rebuilding the position
or matching the candidates. The Eval Pairs memo of issue #11466 removes the
repeated walks inside one test file, but the first walk per weight vector
still pays one probe per candidate, and the corpus grows with every promotion
and every blade `moves` entry.

**Evidence.** Measured at `dd4b818bb` (base of issue #11466), 681 committed
verdicts (registry + Verdict Lock), 2,606 matched candidates, one walk at
`FIT_BASE_EVAL_WEIGHTS` on the MacBook under load (load average ~45 on 8
cores): `buildVerdictState` 6.0 s, `resolveVerdictMoves` 7.5 s, the whole
`evalPairsOf` 169.6 s. Build + match is ~8% of the walk; the probe and the
two probe-driven classifiers are the rest.

A second, smaller cost sits beside it:
`sequencingPairClassifier` (`convex/gre/ai/verdicts/evalPairs.ts`) re-probes
the `right` candidate that `candidateFeatures` has just probed, with the same
state, move and weights but without `passResolvedItemId`, so it cannot simply
reuse the settled state — one extra probe per verdict with a non-pass pair.

**Why it may not deserve its own issue.** The memo removes the repeated
walks, PR #11550 (issue #11546) sizes the remaining cold walks' timeouts from
the corpus, and the probe is the production rollout policy's own: speeding it
up is a search-performance question, not a verdict one. It deserves a ticket
only if the corpus-sized budgets start growing faster than the corpus does,
or the lane's `eval-weights-fit` guard (one cold walk, ~30 s idle) outgrows
the ≤ 10 s cheap-guard tier it was admitted at.
