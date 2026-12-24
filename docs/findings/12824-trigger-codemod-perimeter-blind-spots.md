---
title: triggers:migrate cannot see triggers outside a card's own literal triggeredAbilities
discoveredBy: 12824
status: draft
confidence: high
---

**What is wrong.** `bun run triggers:migrate --dry-run` saw only 1 of the 36
`authored` triggers issue #12824 rewrote. ADR 0182 §7 puts all of them in the
perimeter, but the codemod's source scanner (`scripts/lib/trigger-migrate/source.ts`)
reads only a `triggeredAbilities: [...]` property sitting directly in a
`defineCard(() => ({ ... }))` literal. It skips five shapes:

- a helper that builds the definition: `makeDualLand({ surveilLand })` in
  `convex/cards/abilities/index.ts` (10 cards), and `makeVehicle({...})`
  (Smuggler's Copter, Esika's Chariot)
- a `defineCard(() => { ...; return {...} })` block body (Cloak and Dagger,
  Entwined)
- `withSaddle({...}, n)` and other wrappers around the literal (Caustic Bronco)
- `triggeredGrantTemplates` (Phantasmal Image, Serra Paragon, Kaldra
  Compleat, Nadu, Astrologian's Planisphere)
- `backFace.triggeredAbilities` in a face module or inline (Mishra, Lost to
  Phyrexia, Aang and La, The Sensational She-Hulk, Etali, Primal Sickness,
  Hanweir, the Writhing Township)

**Evidence.** The dry run over the 14 set files of issue #12824 at `573b74cfd`
reports `mechanical 1` (The Mightstone and Weakstone). The other 35 offender
lines were found only by the Target milestone guard of issue #9782
(`triggerHeadTargets.test.ts`). They were rewritten by hand and compared with
`compareAbilities` from `scripts/lib/trigger-migrate/equivalence.ts`.

**Why it may not deserve its own issue.** `triggerEscapes.test.ts` finds these
on the whole catalogue (the milestone guard, its subset, is removed), and the batch cut is nearly drained. This matters only if a later
sweep relies on the dry run's count of the catalogue outside the Targets. In
that case the dry run under-reports. `classifyPerimeter`
(`scripts/lib/trigger-escape-markers.ts`) over the expanded catalogue counts
them correctly.
