# Derived Capabilities are Generated Vector columns, admitted row by row on an owner-judged sample

## Status

accepted (2026-12-14, owner grill after the audit of PRD issue #3602 at
`b6c5885ee`). It replaces §5, §7, §8, §13 and §14 of [ADR 0130][adr-0130] and
narrows its §10 and §12; §1–§4, §6, §9 and §11 stand as amended below.
Partly built: the derivator (`convex/gre/ai/capabilities/`) reads one row,
`land-enters`, on both sides; the Generated Vector carries the `cap` family
and the deck fingerprint sums it, but no row is admitted, so no column
exists yet. `bun run capabilities:derive` writes the generated file on
demand; making it base-owned derived state is issue #12851.

## Context

[ADR 0130][adr-0130] decided that a deck's needs are the **Capabilities** its
cards require, derived from card structure, and priced inside the
**Evaluation** as conditional latent value with a distance discount the
**Weight Fit** learns. Three months later the audit found:

- **The pricing mechanism has no home.** [ADR 0187][adr-0187] Decision 10 ends
  the weight table as a correction of the Evaluation. The hand-destination
  tutor is no longer blind either: `rankSearchPool` ranks by
  `libraryTargetWorth` with the hand's need.
- **Half of Deck Needs shipped under another shape.** The **Generated Vector**
  ([ADR 0186][adr-0186]) has 15 `need.*` columns computed by
  `convex/gre/ai/generatedVector/deckNeeds.ts` from structured definition
  fields and the seat's decklist. They read no Capability.
- **A card is described to the Playbook by counts only** — Ops, keywords,
  types, costs. Nothing says what a card provides to, or requires of, the
  cards around it.
- **Three consumers now wait for exactly that**: the **Playbook Policy**
  experiment (PRD issue #12502), the mulligan question (PRD issue #12020) and
  the redesign of Sideboarding (issue #12028).
- **Nobody verifies a Capability today.** The Card Capabilities layer holds 427
  rows, all `reviewed: false`. The feasibility spike
  (`docs/research/capability-derivation-feasibility.md`) measured agreement
  with that layer, not correctness, and found the layer wrong in three cases.
- **Judgement rows fail as booleans.** `reanimatable` on the provides side, read
  as "mana value or power of six or more", agreed with the layer 54% of the
  time; `go-wide` 29%; `sacrifice-fodder` 14%.

## Decision

1. **A derived Capability is a column of the Generated Vector, not a term of
   the Evaluation.** A pure derivator in product code maps a card definition to
   the Capabilities it provides and requires. The vector gains a family that
   counts them per Capability, per side of the relation (provides, requires),
   per zone and per seat. No conditional latent value, no fitted distance
   discount, no new Evaluation term.

2. **Derived in memory once per definition, mirrored in a generated file.**
   The search runs in the client worker, so the Capabilities of a card are
   computed there, once per definition, as the card's Op profile already is.
   A generated file lists every playable card's Capabilities and, per rule, how
   many cards it fires on: a review surface and the population the sample is
   drawn from. It is derived state ([ADR 0157][adr-0157]): regenerated on the
   base, never carried by a PR. No Convex table.

3. **A row states a mechanical fact and, where one exists, a magnitude.** A
   Capability says only what the requiring card's own filter checks: every
   creature card is `reanimatable`, because that is what the spell asks of its
   target. How good a provider is rides a separate magnitude column (mana
   value; number of tokens made), and what a magnitude is worth is for the
   reader of the vector to learn. No structural threshold is written by hand.
   The bounded registry rows the draft Bot uses (`reanimatable-mv-2` and its
   kin) stay the draft Bot's.

4. **One authority for "met".** A Capability a card requires becomes one more
   requirement shape inside `deckNeeds.ts`; the existing `need.*` measures
   (requirements, met, distance) then move on the very move that supplies the
   provider. The raw Capability columns are added beside them because the
   aggregate loses which Capability and which zone. No second computation of
   satisfaction exists anywhere.

5. **The opponent's side is counted on public zones only.** Battlefield,
   graveyard and exile of the other seat feed the raw columns; its hand and
   library read zero. The opponent's Needs — what its deck requires and whether
   it is met — are a later slice and need its decklist.

6. **A row enters the vector only after the owner has judged a sample of it.**
   Per Capability and per side, two samples are drawn from the generated file:
   - precision — 30 cards the derivator tagged (all of them when fewer): the
     row passes with at least 27 right;
   - recall — up to 30 cards it did not tag, nominated by disagreement with the
     layer and by a model: the row passes when it missed at most 6.

   The thresholds are fixed here, before any reading. A row that misses stays
   out of the vector with its reason written, and is sampled again after its
   rule changes. The owner judges in the Card Profile editor, through a sample
   queue; each judged card becomes a `reviewed: true` row of the Card
   Capabilities layer and a regression fixture the derivator must keep
   reproducing.

   Built: `bun run capability:sample` draws a sample and reads a judged one;
   the Card Profiles tool's **Capability Sample** filter is the queue; and
   `reviewedRows.bot.test.ts` keeps every reviewed row, with the
   disagreements a passing sample leaves listed in
   `reviewedDisagreements.ts`. No sample has been judged yet.

7. **A trigger closure is reported as unread, never guessed.** The derivator
   reads a **Trigger Head** where one exists and names the shape it could not
   read otherwise. This work starts after PRD issue #9771 ([ADR 0182][adr-0182])
   closes, by the owner's ruling, so that the hand-written catalogue exposes
   heads too.

8. **Waves follow the Playbook's store, not the catalogue.** A row that fires
   on no deck with entries in the store can show nothing. First wave: the Lands
   cluster, on Mono-Green Amulet Titan (the deck with the mulligan round and
   the most entries). Second: the graveyard and reanimation cluster, with
   Living End. Then by the number of store entries each row lights, read from
   the generated file. A missing row found on the way goes through the existing
   promotion bar (two providers, two requirers, an example per side).

9. **Acceptance is correctness.** The work is done when the rows of the first
   two waves have passed their samples, every uncovered requirement on the
   `vintage-cube` and `modern-metagame` Target decks has a named cause, and the
   columns are in the vector, in the rebuilt store entries and in the deck
   fingerprint. No strength or usefulness threshold belongs to it: what the
   columns are worth is read by the Playbook Policy experiment, on its own
   terms.

10. **The Playbook Policy experiment waits for these columns.** PRD issue
    #12502 was written to run on what existed and repeat later; by the owner's
    ruling it runs once, after the first two waves, so its exam is read once
    with the Capabilities in. The same experiment can switch the family off to
    measure what it adds.

## What this leaves out

- **A relation across the table.** A card that denies what the other deck
  requires (a nonbasic-land hoser against a lands deck, graveyard removal
  against reanimation) is neither a provider nor a requirer. A third side of
  the same rows is the likely shape; it needs rules that read static effects
  and has no consumer until Sideboarding is redesigned. Recorded on issue
  #12028 as that design's starting point.
- **An archetype hint checked against the derivation** (ADR 0130 §12). The
  Playbook Policy compares three forms of deck identity itself (issue #12506).
- **The library summary for reveal and draw valuers** (ADR 0130 §11). It is an
  Evaluation question, independent of Capabilities, and keeps its own issue
  (#3611).

## Consequences

- The Capability registry leaves `convex/limited/` for a neutral home beside the
  Mechanics Registry (ADR 0130 §3, unchanged): the play Bot may not import from
  the Limited subsystem.
- Adding the family changes every stored vector. Playbook entries are rebuilt
  once with `rebuildEntryVectors`; likeness distances shift, so the separability
  epsilon and the pull curve are tuned after the columns are in, not before.
- The vector grows by a few hundred columns on about eleven thousand. It is
  computed at the root (a Playbook entry, a mulligan question, a Verdict's
  features), never at a search node. The one cost not yet measured is the join
  inside `deckNeeds.ts`; the slice that adds it states it.
- A card that compiles tomorrow carries its Capabilities the same day, for every
  admitted row, without being sampled. The per-rule firing counts in the
  generated file are how a misread shape on a new card shows up.
- The owner's review, which was to happen "after the Vintage Cube release", now
  gates the vector. Its volume is bounded by the wave, not by the catalogue.
- The draft Bot gains a checker for its unreviewed layer as a side effect.

[adr-0130]: 0130-deck-plan-is-derived-unmet-capabilities.md
[adr-0157]: 0157-derived-whole-file-state-leaves-the-pr.md
[adr-0182]: 0182-triggers-are-data-every-card-authors-the-trigger-descriptor.md
[adr-0186]: 0186-the-evaluation-grows-a-generated-vector-fitted-behind-measured-gates.md
[adr-0187]: 0187-the-playbook-a-private-store-of-judged-play-consulted-by-likeness.md
