import type { CoverageCounts } from "@convex/corpusCoverage";
import {
    completeCount,
    completePercent,
    formatCount,
    unusedCount,
} from "~/lib/corpusCoverage";
import CoverageProgress from "./coverage-progress";

export default function CoverageFormatRow({
    name,
    counts,
    breakdown,
}: {
    name: string;
    counts: CoverageCounts;
    breakdown: boolean;
}) {
    return (
        <li data-coverage-format={name} className="flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-3 type-panel-title text-parchment">
                <h3>{name}</h3>
                <p>{completePercent(counts)}</p>
            </div>
            <CoverageProgress name={name} counts={counts} />
            <p className="type-secondary text-text-muted tabular-nums">
                {formatCount(completeCount(counts))} of{" "}
                {formatCount(counts.cards)} cards complete
                {breakdown &&
                    `: ${formatCount(counts.grammar)} from the card's text, ${formatCount(counts.handWritten)} by hand. Another ${formatCount(unusedCount(counts))} playable.`}
            </p>
        </li>
    );
}
