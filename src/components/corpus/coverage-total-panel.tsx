import type { CoverageCounts } from "@convex/corpusCoverage";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import {
    COVERAGE_SEGMENTS,
    completeCount,
    completePercent,
    formatCount,
    segmentCount,
} from "~/lib/corpusCoverage";
import CoverageBar from "./coverage-bar";

/** The whole corpus: the headline, its bar, and the legend both panels share. */
export default function CoverageTotalPanel({
    counts,
}: {
    counts: CoverageCounts;
}) {
    return (
        <Panel>
            <PanelHeader title="All cards" />
            <PanelBody className="gap-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <p
                        data-coverage-total=""
                        className="type-display text-parchment"
                    >
                        {completePercent(counts)}
                    </p>
                    <p className="type-body text-text-muted">
                        {formatCount(completeCount(counts))} of{" "}
                        {formatCount(counts.cards)} cards complete
                    </p>
                </div>
                <CoverageBar name="All cards" counts={counts} className="h-3" />
                <ul className="flex flex-col gap-1.5 type-secondary">
                    {COVERAGE_SEGMENTS.map(({ id, label, fill }) => (
                        <li key={id} className="flex items-baseline gap-2">
                            <span
                                aria-hidden="true"
                                className={`size-2.5 shrink-0 rounded-sm ${fill}`}
                            />
                            <span className="min-w-0 flex-1 text-text">
                                {label}
                            </span>
                            <span className="text-text-muted tabular-nums">
                                {formatCount(segmentCount(counts, id))}
                            </span>
                        </li>
                    ))}
                </ul>
                <p className="type-secondary text-text-muted">
                    Of the last group, the Bot was tried on{" "}
                    {formatCount(counts.botGap)} and did not use them;{" "}
                    {formatCount(counts.untested)} have not been tried yet.
                </p>
            </PanelBody>
        </Panel>
    );
}
