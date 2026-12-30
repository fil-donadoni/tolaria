import { FORMAT_LABELS, toFormatId } from "@convex/formatAdmission";
import EmptyState from "@/components/ui/empty-state";
import { TabsContent } from "@/components/ui/tabs";
import type { BotGapGroup } from "~/lib/corpusCoverage";

/** One reason's tab panel. The height is fixed and the list scrolls inside it,
 *  so neither a long list nor a tab switch moves the page. `flex-none` because
 *  the panel's own `flex-1` would size it to its content instead. */
export default function CorpusBotGapGroup({ group }: { group: BotGapGroup }) {
    return (
        <TabsContent
            value={group.cause}
            data-bot-gap-cause={group.cause}
            className="flex h-[60vh] flex-none flex-col gap-3 overflow-y-auto pr-1"
        >
            <p className="type-secondary text-text-muted">{group.label}</p>
            {group.cards.length === 0 && (
                <EmptyState message="No card matches in this tab." />
            )}
            <ul className="flex flex-col gap-3">
                {group.cards.map((card) => (
                    <li key={card.oracleId}>
                        <p className="type-body text-text">{card.name}</p>
                        <p className="type-secondary text-text-muted">
                            {[
                                card.source === "hand-written"
                                    ? "By hand"
                                    : "From the card's text",
                                ...card.formats.map(
                                    (f) => FORMAT_LABELS[toFormatId(f)]
                                ),
                            ].join(", ")}
                        </p>
                    </li>
                ))}
            </ul>
        </TabsContent>
    );
}
