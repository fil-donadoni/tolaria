# The affected player chooses which replacement applies first, raised by a probe of the whole unit of work

## Status

accepted (2026-12-05, issue #3350, slice 4 of PRD issue #2054). Generalises
ADR 0061 (the draw-replacement resumable seam).

## Context

CR 616.1: when two or more replacement and/or prevention effects would modify
the same event, the affected player (or the affected object's controller)
chooses which applies first, and asks again after each one applies (CR
616.1f); two players choosing at once choose in APNAP order. Until now the
engine never asked. It applied a fixed order (`orderReplacementCandidates`),
which slices 1–3 of the PRD made explicit: one ordered candidate set, the CR
616.1a–d ladder (`narrowByPrecedenceLadder`) and the CR 616.1e equivalence
predicate (`isReplacementChoiceOwed`), which says when the order can change
the outcome.

The damage funnel (`runDamageReplacement`) is pure and synchronous. It is
called from deep inside a resolving Effect Script and from the combat damage
step, and CR 510.2 forbids dealing part of a combat damage step: a prompt
raised between two of its damage events would break the simultaneity. ADR
0061 solved a narrower version for draws with a resumable seam at the draw
step, a single known site.

## Decision

1. **A choice is discovered by a probe of the whole unit of work.** A unit is
   a stack resolution (`resolveTopOfStack`) or a combat damage step
   (`dealCombatDamageStep`). When two or more effects that can join the free
   choice are up (`damageReplacementChoicePossible`, a cheap
   over-approximation), the unit first runs on a clone of the state
   (`cloneGameState`) inside a probe session (`gre/replacementOrder.ts`). Every owed round
   the ledger cannot answer is recorded and stood in for by the conservative
   order, so the probe finds every open choice of the unit in one run, but
   only the first open round of each event: later rounds depend on the
   answer.
2. **Open choices suspend the unit before any of it runs.** They are enqueued
   as `replacement-order` pending choices, APNAP-ordered (CR 101.4). Only the
   FIFO head awaits an answer. The real state is untouched. A combat step
   keeps its assignments on `state.combat` and stays unconfirmed.
3. **The answer goes to a ledger keyed by event identity.**
   `submitReplacementOrder` commits the pick under the event's key (source,
   recipient, amount, combat-ness and the occurrence within the unit) and its
   CR 616.1f round (`GameState.replacementOrderDecisions`). When the queue
   empties it resumes the unit, which probes again. A new round opened by the
   pick is asked; otherwise the unit runs for real inside a live session,
   reads every pick back and clears the ledger. A resumed pass re-derives the
   same candidates and never re-prompts.
4. **Outside a session the loop never asks.** A damage event dealt by neither
   unit (a mana ability's self-damage) keeps the conservative order, as do
   the Bot's search-side combat shortcuts.
5. **Only the damage family joins in this slice.** The choice ranges over the
   source-scoped CR 615 shields, the CR 614 continuous replacements, and the
   one-shot prevent-and-gain-life shield (Reverse Damage), which the loop can
   apply ahead of its store's downstream rank. The other one-shot shields,
   the target-keyed CR 615 shields and protection keep their downstream
   rank. Each later family or class joins this seam in its own slice.
6. **The Bot answers in-tree.** One candidate per offered option, valued by
   search through the same submit primitive. The non-chooser's wire copy
   carries the pause and the event but not the options or the ledger key. No
   label ever names a face-down permanent.

## Consequences

- The canonical divergence is fixed: a source-scoped shield beside Reverse
  Damage on one event offers both orders. Reverse Damage first prevents the
  damage and gains the life.
- A unit that may owe a choice runs twice, once on the clone and once for
  real. The gate keeps the common board at one candidate scan per unit.
- `tracked-by: #2054` leaves the damage funnel. The orders not yet on the
  seam keep their markers, re-pointed at the slices that will move them.
