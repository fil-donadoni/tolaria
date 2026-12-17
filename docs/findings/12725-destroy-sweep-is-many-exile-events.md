---
title: A forEach/destroy sweep makes one exile event per victim, not one
discoveredBy: 12725
status: triaged
issue: 13041
confidence: high
---

**What is wrong.** "Destroy all …" is one event (CR 603.2c). When a replacement
exiles the victims (Rest in Peace), a "whenever one or more cards are put into
exile" ability must trigger once. `SpellContext.destroyAll` opens
`withCardsExiledBatch` around its loop; `execForEach`
(`convex/gre/effects/interpreter.ts`) does not, though it already knows the
shape (`destroysEachMember`).

**Evidence.** Rest in Peace, Ketramose, the New Dawn and three Grizzly Bears on
the battlefield, on the turn of Ketramose's controller. Damnation (`destroyAll`)
puts one Ketramose trigger on the stack; Jokulhaups (`forEach`/`destroy`) puts
three, so its controller draws three and loses three. Every sweep written as
data has it, Armageddon included. Obliterate keeps its closure for this reason.

**Fix.** Open the batch in `execForEach` when `destroysEachMember(op.effects)`,
on a path that cannot suspend half-way; then Obliterate, Damnation and Wrath of
God can move to data.

**Why it may not deserve its own issue.** It takes an exile replacement, a batch
exile trigger and a mass destruction together.
