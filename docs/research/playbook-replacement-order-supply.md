# `replacement-order` supply from a Hardened Scales vertical round (issue #12198)

> **Measured at `3f096879e` (2026-12-20)**, on the Huawei (huawei-pass-3).
> The run directory was a scratch one and is not kept. Only aggregates appear
> here.

**Question.** Issue #12173's sample of 96 games over the whole population
asked no `replacement-order` decision (CR 616.1). The owner chose to look for
one in a real list before accepting the `must` tier as the floor. That list
is `hardened-scales`, a population deck holding several `counter-placed`
replacement effects: 4 Hardened Scales, 4 Zabaz, the Glimmerwasp and 1 Loading
Zone, beside Arcbound Ravager, Walking Ballista, Hangarback Walker and The
Ozolith. Do its games ask the kind?

**Run.**

```bash
bun run playbook:synthetic sample --run $RUN --focus hardened-scales --games 24
# stopped by hand after the first 16 games had been written (pass time bound),
# then re-run on that prefix (no game replayed) to print the census:
bun run playbook:synthetic sample --run $RUN --focus hardened-scales --games 16
```

Defaults otherwise: 100 iterations, 4 workers, 1800 CPU seconds a game.

**Result.**

```
16 games written (7 decided, 7 timed out, 2 exam-side skipped), 553 positions
hardened-scales: 341 positions it decides
decisions per move kind (the kind the Bot played), over 9 games (7 written without a census):
```

No `replacement-order` row: no decided game asked it. The census lists the 13
kinds that were asked, from `pass` (1,700 decisions) down to `name-card` (1).
The 7 games that timed out carry no census, so whatever they asked is unseen.

**Why the deck rarely asks.** The engine asks the affected player to order
counter-placement replacements only when the orders end differently
(`isOutcomeChoiceOwed` in `convex/gre/replacements.ts` applies each order on a
clone and compares the results, CR 616.1e). Hardened Scales and Zabaz each add
one counter, so either order gives the same count, and nobody is asked. Only
the one Loading Zone (it doubles) beside an adder makes the order matter:
(n + 1) × 2 against 2n + 1. That takes the deck's single copy in play together
with Scales or Zabaz when counters land.

**Conclusion.** Option 2 of issue #12198 holds: `replacement-order` has no
Bot-against-Bot route in today's population, and the `must` tier is its floor.
A deck built only to ask the question stays out of scope (owner decision,
issue #12198).
