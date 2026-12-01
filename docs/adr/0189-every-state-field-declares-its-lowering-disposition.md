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
