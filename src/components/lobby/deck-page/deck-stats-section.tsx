import { Panel } from "~/components/ui/panel";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckPageModel } from "~/lib/deck-page/deckPageModel";
import type { DeckFocus } from "~/lib/deck-page/deckPageTypes";
import type { DeckCard } from "~/types/game";
import DeckStatFigure from "./deck-stat-figure";
import DeckStatsCurves from "./deck-stats-curves";
import DeckStatsHand from "./deck-stats-hand";
import DeckStatsMana from "./deck-stats-mana";
import DeckStatsOdds from "./deck-stats-odds";
import DeckStatsTokens from "./deck-stats-tokens";

/** The Maindeck in numbers (issue #15161). Picking a line or a bar lists its
 *  cards: under the preview column, or in a sheet where there is none. */
export default function DeckStatsSection({
    id,
    cards,
    model,
    focus,
    onFocus,
    reader,
}: {
    id: string;
    /** The Maindeck. */
    cards: readonly DeckCard[];
    model: DeckPageModel;
    focus: DeckFocus | null;
    onFocus: (focus: DeckFocus) => void;
    reader: DeckCardReader;
}) {
    const picks = { model, focus, onFocus };
    return (
        <section
            id={id}
            aria-label="Deck stats"
            className="flex scroll-mt-4 flex-col gap-4"
        >
            <Panel
                density="comfortable"
                className="grid grid-cols-3 gap-4 sm:grid-cols-6"
            >
                <DeckStatFigure
                    value={model.average.toFixed(2)}
                    label="average mana value"
                />
                <DeckStatFigure
                    value={model.totalValue}
                    label="total mana value"
                />
                <DeckStatFigure value={model.creatureCount} label="creatures" />
                <DeckStatFigure
                    value={model.spellCount - model.creatureCount}
                    label="other spells"
                />
                <DeckStatFigure value={model.landCount} label="lands" />
                <DeckStatFigure
                    value={`${Math.round((model.landCount / model.size) * 100)}%`}
                    label="land share"
                />
            </Panel>
            <div className="grid items-start gap-4 xl:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-4">
                    {model.mana.length > 0 && (
                        <DeckStatsMana
                            mana={model.mana}
                            focus={focus}
                            onFocus={onFocus}
                        />
                    )}
                    <DeckStatsHand rows={model.main} reader={reader} />
                </div>
                <div className="flex min-w-0 flex-col gap-4">
                    <DeckStatsOdds {...picks} />
                    <DeckStatsTokens cards={cards} />
                </div>
            </div>
            {model.spells.length > 0 && <DeckStatsCurves {...picks} />}
        </section>
    );
}
