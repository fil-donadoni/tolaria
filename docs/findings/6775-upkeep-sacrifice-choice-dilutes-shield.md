---
title: The Bot lets removal kill a creature whose upkeep trigger forces a sacrifice, though its own sacrifice outlet would shield it
discoveredBy: 6775
status: draft
confidence: medium
---

**What is wrong.** Devouring Strossus on the Bot's battlefield with three
Grizzly Bears beside it, one untapped Swamp, the opponent's Murder on the stack
aimed at the Strossus, the opponent with no creature: the Bot passes on every
seed (200 iterations, seeds 0xb1ade and 1 to 4) instead of sacrificing a Bears
to regenerate (CR 701.19a). The same position with Cateran Overlord (no upkeep
trigger) is answered correctly. This is the PR #11426 blade entry "Sacrifice-for-regeneration
outlet: regenerates in response to removal".

**Evidence.** Seed 1 root: `pass` 0.664 mean reward / margin 298,
the activation 0.590 / 184. Rollouts played from the root after each move give the
opposite order: 0.664 for `pass` and 0.726 for the activation, 30 rollouts each,
and every activation rollout ends with the Strossus alive. So the loss is
inside the tree below the activation edge. The likely cause is the Bot's own
upkeep "sacrifice a creature" choice node (candidates: the Strossus or a
Bears). Exploration there spends visits on sacrificing the Strossus itself,
and the `pass` line has no such node. Not checked: a re-activation on the live
stack below the edge can dilute it the same way. The result is the same with
or without the issue #6775 rollout tie-break.

**Why it may not deserve its own issue.** One card in the catalogue pairs a
forced upkeep sacrifice with a sacrifice-for-regeneration outlet. The general
shape (a choice node below a root edge splitting its visits on an obvious
self-harm) may already be covered by the choice-node priors
(`choicePriors.ts`).
