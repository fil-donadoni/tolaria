// Booster Config data model (ADR 0055/0056). A Booster Config is checked-in
// repo data describing a Draftable Set's real pack structure: weighted print
// sheets plus one or more weighted booster "recipes" that draw a fixed count
// of cards from named sheets. Cards are addressed by Scryfall id (the same
// id space `CardDefinition.id` / `CardPrint.printId` use), never by the raw
// MTGJSON UUID — see `mtgjsonImport.ts` for the UUID → Scryfall id mapping
// that produces this shape.
//
// Foilness does not exist here (ADR 0056): the importer drops every foil
// print sheet and every booster variant that references one. In a set whose
// every booster has a foil slot, the foil sheet is an ordinary sheet instead.

/** A weighted print sheet: Scryfall id → relative pull weight. `totalWeight`
 *  is the sum of `cards`' weights, kept in sync by the importer so a reader
 *  never has to recompute it (renormalized after any card is stripped). */
export interface BoosterSheet {
    cards: Record<string, number>;
    totalWeight: number;
    /** MTGJSON's sheet flag: `true` lets one pack hold the same card twice
     *  from this sheet (a with-replacement draw). Absent means duplicate-free
     *  — `generateBooster` excludes an id once drawn into the pack. Carried
     *  by the importer only when MTGJSON sets it. */
    allowDuplicates?: true;
}

/** One weighted "recipe" for assembling a pack: `contents` maps a sheet name
 *  (a key of `BoosterConfig.sheets`) to how many cards to draw from it. A
 *  Booster Config can carry several variants (e.g. MTGJSON's foil-slot
 *  variants before they are dropped); `weight` is this variant's share of
 *  `BoosterConfig.boostersTotalWeight`. */
export interface BoosterVariant {
    contents: Record<string, number>;
    weight: number;
}

/** A set's complete Booster Config: everything `generateBooster` needs to
 *  sample one pack, and everything `computeDraftability` needs to check
 *  every printable card resolves to an implemented `CardDefinition`. */
export interface BoosterConfig {
    /** Lowercase set code, e.g. "lea". */
    setCode: string;
    /** Sum of `boosters[].weight` — kept in sync by the importer. */
    boostersTotalWeight: number;
    boosters: BoosterVariant[];
    sheets: Record<string, BoosterSheet>;
    /** Print ID → Card ID, for every sheet card whose printing is NOT its
     *  Card Definition's own (a reprint: Alpha's basic lands, Ice Age's
     *  Counterspell). A Print ID is not in the registry (ADR 0140 §5), so this
     *  is how a checked-in sheet card is recognised as an implemented card
     *  without a database read — the client's Draft Lab has none. Absent when
     *  every sheet card is its definition's own printing. Written by the
     *  importer from MTGJSON's oracle ids, never by hand. */
    printCardIds?: Record<string, string>;
}
