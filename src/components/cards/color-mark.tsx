import ManaSymbol from "~/components/cards/mana-symbol";
import { DECK_COLOR_BG, DECK_COLOR_NAME } from "~/lib/deck-page/deckPageLabels";
import type { DeckColorKey } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";

/** A colour the way a deck view marks it everywhere: its mana symbol, or the
 *  gold disc of multicolour, which has none. */
export default function ColorMark({
    color,
    size = 16,
}: {
    color: DeckColorKey;
    /** Px. */
    size?: number;
}) {
    const box = { width: size, height: size };
    if (color === "M")
        return (
            <span
                className={cn("block shrink-0 rounded-full", DECK_COLOR_BG.M)}
                style={box}
            >
                <span className="sr-only">{DECK_COLOR_NAME.M}</span>
            </span>
        );
    return (
        <span
            className="block shrink-0 [&>img]:block [&>img]:size-full"
            style={box}
        >
            <ManaSymbol symbol={color} />
        </span>
    );
}
