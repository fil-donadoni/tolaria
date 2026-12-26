---
title: A checked-in Booster Config keeps the Card ID a card had when it was imported
discoveredBy: 14676
status: draft
confidence: high
---

**What is wrong.** `BoosterConfig.printCardIds` is written at import time from
`data/card-index.json`. When a card later becomes compiled and its Card ID moves
to another printing, the committed config still names the old one, the card reads
as unimplemented, and `dropUnimplementedCards` removes it from the packs. Nothing
reds: the guard only asks for 80% per sheet.

**Evidence.** Re-importing with the importer as it was before issue #14676 already
changes two files. `apc.json` maps Phyrexian Rager (`3addf34c…`) to `c0a29ba4…`,
an id no longer in the card index, so Apocalypse packs never hold it and the set
shows "1 missing". `inv.json` has no entry for Blinding Light (`882c1e15…`), now
defined by its Mirage printing, so Invasion packs never hold it. The importer
change of issue #14676 produces the same two diffs, byte for byte.

**Why it may not deserve its own issue.** The repair is re-running
`scripts/import-booster-config.ts` for INV and APC. What would earn an issue is a
check that a re-import is a no-op, so the next move is caught.
