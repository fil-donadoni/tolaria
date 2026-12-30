import type { CoverageCounts } from "@convex/corpusCoverage";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import {
    COVERAGE_ROWS,
    completeCount,
    completePercent,
    formatCount,
} from "~/lib/corpusCoverage";
import CoverageProgress from "./coverage-progress";

/** The whole corpus: the headline and its bar; with `breakdown`, where the
 *  cards stand. */
export default function CoverageTotalPanel({
    counts,
    breakdown,
}: {
    counts: CoverageCounts;
    breakdown: boolean;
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
                <CoverageProgress name="All cards" counts={counts} />
                {breakdown && (
                    <ul className="flex flex-col gap-2 type-body">
                        {COVERAGE_ROWS.map(({ id, label }) => (
                            <li
                                key={id}
                                className="flex items-baseline justify-between gap-4"
                            >
                                <span className="text-text">{label}</span>
                                <span className="text-text-muted tabular-nums">
                                    {formatCount(counts[id])}
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
            </PanelBody>
        </Panel>
    );
}
