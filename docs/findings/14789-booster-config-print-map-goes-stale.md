---
title: a checked-in Booster Config's print map goes stale when a card is re-homed
discoveredBy: 14789
status: draft
confidence: high
---

`data/boosters/<set>.json` holds `printCardIds` (sheet print → Card ID), written
once by `scripts/import-booster-config.ts` from `data/card-index.json`. When a
card gets a definition later, or its row moves to another printing, nothing
re-runs the import, and the runtime drops the card from its boosters as
unimplemented.

Re-running the import on the base at `b15bd33a4c` (the importer unchanged)
differs from the checked-in file for two sets:

- `apc.json` maps Phyrexian Rager to `c0a29ba4-…`, a Card ID the index no longer
  has: the card is never dealt in Apocalypse.
- `inv.json` has no entry for Blinding Light (`882c1e15-…` → `99b2192a-…`): never
  dealt in Invasion.

Measure: `computeDraftability` lists both ids as missing. The per-sheet 80%
floor hides them. A guard comparing each checked-in config with a fresh import
would name the next one; the immediate repair is re-running the two imports
(`INV draft`, `APC draft`).
