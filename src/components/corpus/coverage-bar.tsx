import type { CoverageCounts } from "@convex/corpusCoverage";
import { cn } from "@/lib/utils";
import {
    COVERAGE_SEGMENTS,
    completePercent,
    segmentCount,
} from "~/lib/corpusCoverage";

/** One slice of the corpus as a stacked bar. Every number it draws is also
 *  printed beside it, so the bar itself only names its headline. */
export default function CoverageBar({
    name,
    counts,
    className,
}: {
    name: string;
    counts: CoverageCounts;
    className?: string;
}) {
    return (
        <div
            role="img"
            aria-label={`${name}: ${completePercent(counts)} complete`}
            className={cn(
                "flex h-2 w-full gap-0.5 overflow-hidden rounded-round bg-[var(--hairline)]",
                className
            )}
        >
            {COVERAGE_SEGMENTS.map(({ id, fill }) => {
                const count = segmentCount(counts, id);
                return count === 0 ? null : (
                    <span
                        key={id}
                        data-coverage-segment={id}
                        className={fill}
                        style={{ width: `${(count / counts.cards) * 100}%` }}
                    />
                );
            })}
        </div>
    );
}
