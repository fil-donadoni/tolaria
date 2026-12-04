// The home deck shelf shows ONE Format at a time, chosen in a rail (issue
// #11692, PRD #11670). PURE — the rail's order, its "mine + presets" counts
// and the Format a visit lands on. Limited decks are never in the shelf: an
// archive link leads to them.
import { FORMAT_IDS, isFormatId, type FormatId } from "@convex/formats";
import type { LobbyDeck } from "./deckTypes";

/** The shelf's Formats, in the rail's fixed order — the registry's display
 *  order minus Limited (a Limited deck belongs to an Event, so it lives in
 *  the archive). A Format with no deck stays in the rail. */
export const SHELF_FORMATS: readonly FormatId[] = FORMAT_IDS.filter(
    (format) => format !== "limited"
);

export type ShelfFormat = FormatId;

/** The Format a visit opens on: the remembered one while it is still a shelf
 *  Format, else the first (a new player, a stale or retired value, or the
 *  old "all"/"limited" choice the pre-rail select could store). */
export function resolveShelfFormat(stored: string | null): ShelfFormat {
    if (
        stored !== null &&
        isFormatId(stored) &&
        SHELF_FORMATS.includes(stored)
    ) {
        return stored;
    }
    return SHELF_FORMATS[0];
}

export interface ShelfFormatCount {
    mine: number;
    presets: number;
}

/** One rail entry's count: the player's own decks of the Format and its
 *  presets — read "mine + presets". */
export function shelfFormatCount(
    decks: readonly LobbyDeck[],
    format: FormatId
): ShelfFormatCount {
    const out: ShelfFormatCount = { mine: 0, presets: 0 };
    for (const deck of decks) {
        if (deck.format !== format) continue;
        if (deck.kind === "user") out.mine += 1;
        else out.presets += 1;
    }
    return out;
}

/** How many Limited decks the archive link stands for. */
export function limitedDeckCount(decks: readonly LobbyDeck[]): number {
    return decks.filter((deck) => deck.format === "limited").length;
}
