import DeckStatsCurveChart from "~/components/deckbuilder/deck-stats-curve-chart";
import { Panel } from "~/components/ui/panel";
import type { DeckPageModel } from "~/lib/deck-page/deckPageModel";
import DeckColorsTable from "./deck-colors-table";

/** The mana curve with the deck's colours beside it (issue #15161): one
 *  compact panel, two titles on one line. On a phone the curve stays stuck
 *  above the cards it scrolls to, and the colours follow it. */
export default function DeckCurvePanel({
    model,
    lit,
    phone,
    onPick,
}: {
    model: DeckPageModel;
    /** The bucket in the spotlight. */
    lit: number | null;
    phone: boolean;
    onPick: (bucket: number) => void;
}) {
    const title = (
        <div className="flex h-7 items-center justify-between gap-6">
            <h2 className="type-panel-title text-parchment">Mana curve</h2>
            <span className="type-secondary text-text-muted">
                Average{" "}
                <strong className="text-parchment tabular-nums">
                    {model.average.toFixed(2)}
                </strong>
            </span>
        </div>
    );
    const chart = (
        <DeckStatsCurveChart
            curve={model.buckets.map((b) => b.count)}
            lit={lit}
            onPick={onPick}
            className={phone ? "[--curve-h:44px]" : "[--curve-h:56px]"}
        />
    );
    const colors = model.mana.length > 0 && (
        <DeckColorsTable mana={model.mana} />
    );
    if (phone)
        return (
            <>
                {title}
                <div className="sticky top-0 z-20 -mx-4 -mt-3 bg-surface-base px-4">
                    {chart}
                </div>
                {colors}
            </>
        );
    return (
        <Panel
            density="compact"
            className="flex w-fit max-w-full items-start gap-6"
        >
            <div className="flex shrink-0 flex-col">
                <h2 className="type-panel-title text-parchment">Mana curve</h2>
                <span className="type-secondary text-text-muted">
                    Average{" "}
                    <strong className="text-parchment tabular-nums">
                        {model.average.toFixed(2)}
                    </strong>
                </span>
            </div>
            <div className="w-80 min-w-0">{chart}</div>
            {colors && (
                <div className="border-l border-border-subtle pl-6">
                    {colors}
                </div>
            )}
        </Panel>
    );
}
