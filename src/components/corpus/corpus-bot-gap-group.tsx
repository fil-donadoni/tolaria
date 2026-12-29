import { FORMAT_LABELS, toFormatId } from "@convex/formatAdmission";
import { Badge } from "@/components/ui/badge";
import type { BotGapGroup } from "~/lib/corpusCoverage";

export default function CorpusBotGapGroup({ group }: { group: BotGapGroup }) {
    return (
        <section
            data-bot-gap-cause={group.cause}
            className="flex flex-col gap-3"
        >
            <div className="flex items-center justify-between gap-3">
                <h3 className="type-panel-title text-parchment">
                    {group.label}
                </h3>
                <Badge variant="count">{group.cards.length}</Badge>
            </div>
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
        </section>
    );
}
