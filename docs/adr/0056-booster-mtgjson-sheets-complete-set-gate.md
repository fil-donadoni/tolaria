# 0056 — Boosters from MTGJSON print sheets, draftability gated on complete sets

**Superseded by ADR 0059 (2026-11-08, issue #8726):** the completeness gate only; the MTGJSON import and the no-skew principle stand.

## Status

Accepted (2026-07-12), then **superseded by ADR 0059** on the completeness gate: the "every sheet card must resolve" bar is lowered to per-sheet ≥80% (missing cards dropped, weights renormalized). The MTGJSON-import mechanism and the no-placeholder/no-skew principle below still hold — only the 100% threshold is replaced.

## Context

Generating a Booster requires knowing a set's real pack structure and print
distribution. MTGJSON publishes per-set booster configs (slots + weighted print
sheets), including the quirks of old sets. Meanwhile the repo censuses ~160
sets but few are fully implemented — a booster drawn from a partial set would
either skew the distribution or contain unplayable cards.

## Decision

- **Booster Configs are imported from MTGJSON via a repo script** (same pattern
  as the rarity backfill): per-set data files with slots and weighted Booster
  Sheets, mapping MTGJSON UUIDs → Scryfall ids. **Foil and variant slots are
  dropped** — foilness does not exist in the engine. Every new set inherits its
  real pack structure for free; no hand-written per-set pack research.
- **A set is a Draftable Set only when every card in its booster sheets
  resolves to an implemented CardDefinition/CardPrint**, minus cards declared
  out of scope by ADR (treated as absent from the print run). The gate is
  computed mechanically from the imported sheets — no hand-maintained
  whitelist. No booster is ever generated with placeholder or skewed contents.

## Amendment (2026-12-26, issue #14676): Play Boosters

A Play Booster (Bloomburrow, section `play`) has a foil slot in every recipe,
so dropping foil slots would leave no recipe at all. Two rules, both read from
the file, no set named:

- **When every recipe has a foil slot, the foil sheets are read as ordinary
  sheets**, and the pack keeps its real card count. A set with at least one
  recipe without a foil slot is imported as before: its foil sheets and the
  recipes that use them are dropped.
- **A sheet whose cards all belong to another set is dropped**, with every
  recipe that draws from it (Special Guests: 15 packs in 1000). Those cards are
  not in the set's print run, and their ids are not in its MTGJSON file. A sheet
  that mixes known and unknown ids is still an error. *Superseded in part by
  the next amendment.*

## Amendment (2026-12-26, issue #14789): bonus sheets

**A bonus sheet is imported when its set's MTGJSON file is vendored too.** The
importer reads the section's own `sourceSetCodes` and takes the card list of
every other set it finds in `data/json/`; the sheet then keeps its weights and
its recipes, and its cards are dealt as their own prints (`SPG`), resolved
through `printCardIds` like any reprint. Bloomburrow's ten Special Guests are the
first: with `data/json/SPG.json` beside `BLB.json`, 15 packs in 1000 hold one.

A bonus sheet whose set is **not** vendored is dropped with its recipes, as
before, and the import says so. Vendoring the file is a claim that every card on
the sheet has a Card Definition: the per-sheet gate reads the sheet like any
other.

## Considered options

- **Sample only implemented cards** (skewed but works on partial sets):
  rejected — a distorted print run silently misrepresents the Limited
  environment the engine exists to study.
- **Real boosters with unplayable holes**: rejected — phantom bombs in the
  pool are a frustrating, misleading experience.
- **Hand-written per-rarity slot configs**: rejected — unfaithful for old sets
  and a per-set manual research cost.

## Consequences

- Draftability becomes a driver for finishing sets: LEA (complete minus ADR
  0010 exclusions) is the natural first Draftable Set; a set like INV becomes
  draftable the day its census closes.
- The importer needs collector-level print mapping (MTGJSON UUID → Scryfall
  id) that the current card-index does not carry; it lives in the booster
  pipeline, not in `card-index.json`.
