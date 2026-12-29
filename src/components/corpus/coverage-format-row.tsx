import type { CoverageCounts } from "@convex/corpusCoverage";
import {
    completeCount,
    completePercent,
    formatCount,
    segmentCount,
} from "~/lib/corpusCoverage";
import CoverageBar from "./coverage-bar";

export default function CoverageFormatRow({
    name,
    counts,
}: {
    name: string;
    counts: CoverageCounts;
}) {
    return (
        <li
            data-coverage-format={name}
            className="flex flex-col gap-2 border-b border-[var(--hairline)] py-3 first:pt-0 last:border-0 last:pb-0"
        >
            <div className="flex items-baseline justify-between gap-3">
                <h3 className="type-body font-semibold text-parchment">
                    {name}
                </h3>
                <p className="type-body font-semibold text-parchment tabular-nums">
                    {completePercent(counts)}
                </p>
            </div>
            <CoverageBar name={name} counts={counts} />
            <p className="type-secondary text-text-muted tabular-nums">
                {formatCount(completeCount(counts))} of{" "}
                {formatCount(counts.cards)} cards: {formatCount(counts.grammar)}{" "}
                from the card&apos;s text, {formatCount(counts.handWritten)} by
                hand. Another {formatCount(segmentCount(counts, "notUsed"))}{" "}
                playable.
            </p>
        </li>
    );
}
