import type { CorpusCoverage } from "@convex/corpusCoverage";
import { FORMAT_LABELS } from "@convex/formatAdmission";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import CoverageFormatRow from "./coverage-format-row";

export default function CoverageFormatsPanel({
    formats,
    breakdown,
}: {
    formats: CorpusCoverage["formats"];
    breakdown: boolean;
}) {
    return (
        <Panel>
            <PanelHeader
                title="By format"
                subtitle="Each format counts its whole card pool, banned cards included."
            />
            <PanelBody>
                <ul className="flex flex-col gap-5">
                    {formats.map((row) => (
                        <CoverageFormatRow
                            key={row.format}
                            name={FORMAT_LABELS[row.format]}
                            counts={row}
                            breakdown={breakdown}
                        />
                    ))}
                </ul>
            </PanelBody>
        </Panel>
    );
}
