import ManaSymbol from "~/components/cards/mana-symbol";
import { Button } from "~/components/ui/button";
import { focusOn } from "~/lib/deck-page/deckFocus";
import { DECK_COLOR_NAME } from "~/lib/deck-page/deckPageLabels";
import type { DeckManaDemand } from "~/lib/deck-page/deckPageModel";
import type { DeckColorKey, DeckFocus } from "~/lib/deck-page/deckPageTypes";
import { totalCopies } from "~/lib/deck-page/deckRows";
import DeckShareBar from "./deck-share-bar";
import DeckStatsBlock from "./deck-stats-block";

/** What the deck asks for, colour by colour, against what it can make. Both
 *  bars are shares, so the gap between them is the reading. */
export default function DeckStatsMana({
    mana,
    focus,
    onFocus,
}: {
    mana: readonly DeckManaDemand[];
    focus: DeckFocus | null;
    onFocus: (focus: DeckFocus) => void;
}) {
    const pips = mana.reduce((n, m) => n + m.pips, 0) || 1;
    const sources = mana.reduce((n, m) => n + m.sources, 0) || 1;
    return (
        <DeckStatsBlock title="Colour cost and production">
            <div className="grid gap-x-6 gap-y-4 sm:max-xl:grid-cols-2">
                {mana.map((m) => {
                    const name = DECK_COLOR_NAME[m.color as DeckColorKey];
                    const asks = `${name} cost`;
                    const makes = `${name} sources`;
                    return (
                        <div key={m.color} className="flex items-start gap-2">
                            <ManaSymbol
                                symbol={m.color}
                                className="mt-1.5 size-7 shrink-0"
                            />
                            <div className="flex min-w-0 flex-1 flex-col">
                                <Button
                                    variant="ghost"
                                    size="regular"
                                    aria-pressed={focus?.title === asks}
                                    onClick={() =>
                                        onFocus(focusOn(asks, m.asking))
                                    }
                                    className="w-full"
                                >
                                    <DeckShareBar
                                        label="Cost"
                                        share={m.pips / pips}
                                        detail={`${m.pips} symbols on ${totalCopies(m.asking)} cards`}
                                        fill="bg-accent"
                                    />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="regular"
                                    aria-pressed={focus?.title === makes}
                                    onClick={() =>
                                        onFocus(focusOn(makes, m.making))
                                    }
                                    className="w-full"
                                >
                                    <DeckShareBar
                                        label="Production"
                                        share={m.sources / sources}
                                        detail={`${m.sources} sources`}
                                        fill="bg-secondary-accent"
                                    />
                                </Button>
                            </div>
                        </div>
                    );
                })}
            </div>
        </DeckStatsBlock>
    );
}
