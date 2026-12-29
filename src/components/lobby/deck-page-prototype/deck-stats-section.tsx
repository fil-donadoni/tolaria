// PROTOTYPE — throwaway. The stats both views share. Anything clicked lists its
// cards in the preview column, or in a bottom sheet where there is no column.
import { useState } from "react";
import { Panel } from "~/components/ui/panel";
import { Sheet, SheetContent, SheetTitle } from "~/components/ui/sheet";
import type { LobbyDeck } from "~/lib/deckTypes";
import type { Focus, ViewProps } from "./deck-model";
import FocusList from "./focus-list";
import StatsColors from "./stats-colors";
import StatsCurves from "./stats-curves";
import StatsHand from "./stats-hand";
import StatsOdds from "./stats-odds";
import StatsPanel from "./stats-panel";
import StatsTokens from "./stats-tokens";

function Figure({ value, label }: { value: string | number; label: string }) {
    return (
        <div>
            <div className="type-section-title text-parchment">{value}</div>
            <div className="type-secondary text-text-muted">{label}</div>
        </div>
    );
}

export default function DeckStatsSection({
    deck,
    model,
    focus,
    setFocus,
    reader,
    railed,
}: ViewProps & { deck: LobbyDeck; railed: boolean }) {
    const [sheet, setSheet] = useState(false);
    const onFocus = (next: Focus | null) => {
        if (railed && next?.title === focus?.title) return setFocus(null);
        setFocus(next);
        setSheet(true);
    };
    const shared = { model, focus, onFocus };
    const creatures =
        model.byType
            .find((g) => g.type === "Creature")
            ?.rows.reduce((n, r) => n + r.count, 0) ?? 0;

    return (
        <section
            id="deck-stats"
            aria-label="Deck stats"
            className="flex scroll-mt-4 flex-col gap-4"
        >
            <Panel
                density="comfortable"
                className="grid grid-cols-3 gap-4 sm:grid-cols-6"
            >
                <Figure
                    value={model.average.toFixed(2)}
                    label="average mana value"
                />
                <Figure value={model.totalValue} label="total mana value" />
                <Figure value={creatures} label="creatures" />
                <Figure
                    value={model.spellCount - creatures}
                    label="other spells"
                />
                <Figure value={model.landCount} label="lands" />
                <Figure
                    value={`${Math.round((model.landCount / Math.max(1, model.size)) * 100)}%`}
                    label="land share"
                />
            </Panel>
            <div className="grid items-start gap-4 xl:grid-cols-2">
                <div className="flex min-w-0 flex-col gap-4">
                    {model.mana.length > 0 && (
                        <StatsPanel title="Colour cost and production">
                            <StatsColors {...shared} />
                        </StatsPanel>
                    )}
                    <StatsHand model={model} reader={reader} />
                </div>
                <div className="flex min-w-0 flex-col gap-4">
                    <StatsOdds {...shared} />
                    <StatsTokens deck={deck} />
                </div>
            </div>
            <StatsCurves {...shared} />
            <Sheet
                open={!railed && sheet && focus !== null}
                onOpenChange={(open) => {
                    setSheet(open);
                    if (!open) setFocus(null);
                }}
            >
                <SheetContent side="bottom">
                    <SheetTitle className="px-4">{focus?.title}</SheetTitle>
                    <div className="overflow-y-auto px-2 pb-4">
                        {focus && (
                            <FocusList
                                focus={focus}
                                rows={model.main}
                                reader={reader}
                            />
                        )}
                    </div>
                </SheetContent>
            </Sheet>
        </section>
    );
}
