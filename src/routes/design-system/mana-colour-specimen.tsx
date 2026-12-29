// The mana colours a colour SHARE is drawn in, as the deck views mark them
// (issue #15161): symbol, bar and name. Multicolour is the gold disc.
import ColorMark from "~/components/cards/color-mark";
import { DECK_COLOR_BG, DECK_COLOR_NAME } from "~/lib/deck-page/deckPageLabels";
import type { DeckColorKey } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";

export default function ManaColourSpecimen() {
    return (
        <ul className="flex flex-col gap-2 type-secondary text-text">
            {(Object.keys(DECK_COLOR_NAME) as DeckColorKey[]).map((color) => (
                <li key={color} className="flex items-center gap-3">
                    <ColorMark color={color} />
                    <span
                        className={cn(
                            "h-2 w-24 rounded-r-sm",
                            DECK_COLOR_BG[color]
                        )}
                    />
                    <span aria-hidden>{DECK_COLOR_NAME[color]}</span>
                </li>
            ))}
        </ul>
    );
}
