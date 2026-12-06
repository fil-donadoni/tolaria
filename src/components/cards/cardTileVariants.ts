/** The declared variant axes of the ONE card tile (`card-tile.tsx`, issue
 *  #11638, PRD #11621 § E/I). A card tile outside the board is a `CardTile`
 *  with one SIZE and one CONTEXT; anything a caller needs beyond them is a
 *  declared state prop, never a sibling tile.
 *
 *  - SIZE — the tile's nominal width when no ancestor sets `--card-w` (a zoom
 *    slider does), the image's fallback `sizes` hint and the ring and badge
 *    weight: `small` (banlist, printing picker, zone piles), `medium` (search
 *    results, review grids), `large` (the draft pack).
 *  - CONTEXT — what the surface is FOR, which decides the touch gesture, the
 *    hover cue and how the art loads: `search` (a click adds), `zone` (a
 *    click moves or removes, arrows walk the piles), `pack` (a click selects
 *    a pick), `preview` (a card to read; the long-press preview stays on).
 *
 *  Lives apart from the component so the design-system specimen can iterate
 *  the axes without importing a component module's non-component exports. */
export const CARD_TILE_SIZES = ["small", "medium", "large"] as const;
export type CardTileSize = (typeof CARD_TILE_SIZES)[number];

export const CARD_TILE_CONTEXTS = [
    "search",
    "zone",
    "pack",
    "preview",
] as const;
export type CardTileContext = (typeof CARD_TILE_CONTEXTS)[number];

/** Tone of the corner tag (banlist status, printing kind). */
export type CardTileTagTone = "danger" | "accent" | "muted";

/** "The engine acted here, not you": the Booster's Default Pick (ADR 0095)
 *  and the Pool's Unattended Pick (issue #2271). */
export type CardTileSignal = "default-pick" | "unattended";
