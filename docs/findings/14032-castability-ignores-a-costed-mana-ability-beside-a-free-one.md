---
title: Castability ignores a costed mana ability beside a free one
discoveredBy: 14032
status: triaged
issue: 14529
confidence: high
---

**What is wrong.** A land that prints a plain "{T}: Add {C}" and a costed
ability that nets much more (Three Tree City's "{2}, {T}: … the number of
creatures you control of the chosen type", Cabal Stronghold's "{3}, {T}: …") is
counted as one {C}. With five creatures of the chosen type, two other lands and
a {4}{G} creature in hand, the spell is payable, but the client offers no
"Cast" and the Bot has no cast move. A player can still tap the land first and
cast from the floating mana; the Bot never does.

**Evidence.** `hasFree` in `producibleManaUnitsWithDebt`
(`convex/gre/manaAvailability.ts`) drops every costed option of a source that
also has a free one. Reproduced for Three Tree City with `enumerateMoves` in
the review of issue #14032; read, not run, for Cabal Stronghold.

**What a fix must not do.** Preferring the costed option whenever it nets more
hides other casts: with Cabal Stronghold and three Islands, the {3} would take
the Islands a {U}{B} spell needs. The census has to answer "payable either
way", which changes what `boardManaCensus` returns to the castability gate and
to the evaluation.

**Why it may not deserve its own issue.** It should: it outlives the card that
surfaced it, and touches every land of this shape.
