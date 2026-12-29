// The basics a deck still needs (issue #15196): lands up to 40% of the
// format's minimum size (24 of 60, 16 of 40), split by the mana symbols the
// deck's cards ask for.
import type { Color } from "@convex/cards/types";
import type { DeckPageModel } from "~/lib/deck-page/deckPageModel";

export interface SuggestedLands {
    /** The lands the deck should reach. */
    target: number;
    /** Lands still missing. */
    room: number;
    /** How many of the missing ones each colour gets, none left out at 0. */
    split: ReadonlyMap<Color, number>;
}

/** For a format with no minimum size. */
const USUAL_SIZE = 60;

export function suggestedLands(
    { mana, landCount }: Pick<DeckPageModel, "mana" | "landCount">,
    minMain: number
): SuggestedLands {
    const target = Math.round((minMain || USUAL_SIZE) * 0.4);
    const room = Math.max(0, target - landCount);
    const pips = mana.reduce((n, m) => n + m.pips, 0);
    // Largest remainder: the split always adds up to the room left.
    const shares = mana.map((m) => {
        const exact = (m.pips / pips) * room;
        return { color: m.color, whole: Math.floor(exact), rest: exact % 1 };
    });
    let left = room - shares.reduce((n, s) => n + s.whole, 0);
    for (const share of [...shares].sort((a, b) => b.rest - a.rest))
        if (left-- > 0) share.whole += 1;
    return {
        target,
        room,
        split: new Map(
            shares.filter((s) => s.whole > 0).map((s) => [s.color, s.whole])
        ),
    };
}
