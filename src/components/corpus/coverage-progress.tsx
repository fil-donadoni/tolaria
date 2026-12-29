import type { CoverageCounts } from "@convex/corpusCoverage";
import { Progress } from "@/components/ui/progress";
import { completeCount, completePercent } from "~/lib/corpusCoverage";

/** The complete share of one slice of the corpus, on the shared `Progress`. */
export default function CoverageProgress({
    name,
    counts,
}: {
    name: string;
    counts: CoverageCounts;
}) {
    return (
        <Progress
            aria-label={`${name}, complete cards`}
            value={completeCount(counts)}
            max={counts.cards}
            getAriaValueText={() => completePercent(counts)}
        />
    );
}
