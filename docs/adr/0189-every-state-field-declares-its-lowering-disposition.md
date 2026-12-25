# Every state field declares its Lowering Disposition; a relevant field the spec cannot carry refuses

## Status

accepted (2026-12-01, owner grill after the verdict quiz refused a prod position
in issue #11504). Amends the Lowering of ADR 0124 §1 and the residue
reporting of ADR 0127.

## Context

A Verdict is judged on a position rebuilt from its **Scenario Spec**. The
**Lowering** that writes the spec reports what it could not carry as a
`dropped` list. When this ADR was written, that list came from three hand-written
allowlists (card, player and game state). Any field outside them was printed as
"live-only state not captured". The quiz refused only when the rebuilt
candidate list differed from the live one (`different-decision`).

That left two gaps.

1. **A dropped field that changes outcomes but not candidates passes
   silently.** An opponent's Fog this turn (`preventAllCombatDamageThisTurn`)
   leaves every attack legal. The rebuild has no Fog. The tester judges an
   all-out attack on a board where the damage lands, while the Bot chose
   knowing it would not, and the Verdict enters the fit as a judgement on the
   real position. That contradicts **Refusal** as the glossary already defined
   it ("never a position to approximate past").
2. **A new field is a new refusal cause with nobody deciding it.** The static
   census at this ADR found 68 of 114 optional `GameState` fields and 119 of
   170 optional `CardInstanceState` fields outside the allowlists, with
   `PlayerState` uncounted because it has no exhaustiveness guard at all.
   Issue #3461's lowering sweep could name the residue after the fact, but
   nothing forced a decision when a field was added.

## Decision

1. **Every field of `GameState`, `PlayerState` and `CardInstanceState`
   declares a Lowering Disposition** in one of three tables in the lowering
   module, typed exhaustively over the state type's keys so `tsc` reds on a
   missing row:
    - **lowered**: the Scenario Spec carries it and the rebuild restores it;
    - **inert**: it changes neither the legal moves nor the outcome of any
      move (pure bookkeeping: id allocators, image prints, sequence numbers),
      with a written reason. Inert is the narrow case;
    - **inexpressible**: the spec cannot carry it yet (with the issue that will
      lower it) or ever (with the reason it is out of scope, e.g. library
      order).

    The three allowlists become derived from these tables, never hand-written.
    Wire-projection-only keys stay a separate, named tail.

2. **An inexpressible field present on the position refuses** with the
   `state-not-captured` Refusal kind, naming the fields. An inert field is not
   reported at all: nothing is lost.

3. **The first classification fails closed**: a field whose inertness is in
   doubt is inexpressible until its slice proves otherwise.

4. **The work is ordered by measured frequency**: the lowering sweep runs once,
   by hand, round-robin over the modern preset decks with fixed seeds. Its
   ranking of field families orders the lowering tickets. It is not a gate.

## Consequences

- Refusals visible in the quiz rise as soon as the guard lands. Each one is a
  position that previously produced a Verdict on the wrong board, so no sound
  Verdict is lost. They fall as each family's ticket moves its fields to
  **lowered**.
- A new state field cannot land without a disposition, so the map stays
  complete without a sweep.
- `PlayerState` gains the exhaustiveness check it never had.
- Out of scope: logging refusals in prod (the quiz runs in the browser; a
  Convex write would owe ADR 0188's analysis), and library contents and order,
  which stay inexpressible by design.

## Amendment I — a new field owes its lowering in the same PR (2026-12-15, issue #12485)

The decision forced a disposition, not a lowering: `inexpressible` plus an
issue number compiled, so a mechanic could land with its field parked and the
Refusals would rise again with nobody owing the fix.

1. **The pending rows only shrink.** `check:lowering-ratchet` loads the
   disposition module at the merge base and in the working tree and refuses a
   diff that adds a row pending on an issue, a `lowered` or `inert` row turned
   pending included. Re-pointing a row at another issue passes. `outOfScope`
   stays available and is a review judgment.
2. **The ratchet sits in the Batch Gate**, though ADR 0191 sends ratchets to
   Scheduled Health. This one reads a diff, not a state: on the base tip there
   is nothing to compare, so after the merge it could never be red. It costs
   about 0.1 s and runs only when the module changed (`GUARD_TABLE`).
3. **Two more total tables**: `STACK_ITEM_DISPOSITIONS` and
   `COMBAT_STATE_DISPOSITIONS`, read by the residue reporters in place of the
   hand-written stack and combat allowlists. A stack row says which entry kinds
   carry the key (a spell, an ability, a trigger, a keyword trigger). A stack
   object is also a card: a card key the stack treats in its own way has its own
   row; on every other, an ability or trigger follows its source's row and a
   spell refuses. Their pending rows at birth are the baseline (issue #12963,
   issue #12964).
4. **A `lowered` row is proven, not claimed.** `loweringRoundTrip.test.ts`
   generates one case per `lowered` row of the five tables from a fixture that
   carries every one with a value: lower, store, rebuild, compare across
   re-minted ids. A row no specimen carries is red too. Its first run found two
   rows that were not true, both fixed with it: `abilityLossHolds` (a permanent
   a resolved effect stripped came back with its abilities, unreported) and
   `chosenPlayerId`.
5. **The PR says it**: `pr:body-check` asks for a `Lowering:` line on a diff
   that adds a key to a table the base already has.

The round trip has one blind spot. A specimen is staged through the builder, so
a value the builder stages wrongly on both sides is not seen. The family tests,
which stamp live engine state, cover it.

## Amendment II — the CR 613.7 order is lowered (2026-12-25, issue #14687)

A rebuild re-mints every layer timestamp, seat by seat. Until this amendment the
round trip compared them by presence only, so it could not see that a board lost
the order its effects apply in: with Blood Moon and Prismatic Omen on opposite
sides, the spec's `me` always counted as the older.

1. **The spec carries the order, never the stamps**: `ScenarioCard.timestamps`,
   `ScenarioEmblem.timestamp` and `ScenarioContinuousEffect.timestamp` are ranks
   in one numbering over both seats, covering permanents, graveyard sources,
   emblems, keyword counters, animations, overlay ledgers and registry entries
   (`gre/scenarioTimestamps.ts`).
2. **Written only when a rebuild would mint another order**, so an absent rank
   has one meaning and a spec stored before the field keeps its identity and its
   board. That board can be wrong: stored positions are not repaired.
3. **The order-loss reports are gone**, and so is the refusal of an ability loss
   that stood out of order: nothing is lost any more.
4. **The round trip compares the order** of every pair of timestamps, on the
   report rows of both.
