import { FORMAT_LABELS, toFormatId } from "@convex/formatAdmission";
import type { BotGapGroup } from "~/lib/corpusCoverage";

export default function CorpusBotGapGroup({ group }: { group: BotGapGroup }) {
    return (
        <section data-bot-gap-cause={group.cause}>
            <h3 className="type-body font-semibold text-parchment">
                {group.label}{" "}
                <span className="font-normal text-text-muted tabular-nums">
                    ({group.cards.length})
                </span>
            </h3>
            <ul className="mt-1 flex flex-col">
                {group.cards.map((card) => (
                    <li
                        key={card.oracleId}
                        className="flex flex-wrap items-baseline justify-between gap-x-4 border-b border-[var(--hairline)] py-1.5 last:border-0"
                    >
                        <span className="type-body text-text">{card.name}</span>
                        <span className="type-secondary text-text-muted">
                            {[
                                card.source === "hand-written"
                                    ? "By hand"
                                    : "From the card's text",
                                ...card.formats.map(
                                    (f) => FORMAT_LABELS[toFormatId(f)]
                                ),
                            ].join(", ")}
                        </span>
                    </li>
                ))}
            </ul>
        </section>
    );
}
