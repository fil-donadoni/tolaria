// `/coverage` (issue #15240): how much of the card corpus is complete, for
// every logged-in user; for admins, the playable cards the Bot does not use.
import type { CorpusCoverage } from "@convex/corpusCoverage";
import PageContainer from "@/components/ui/page-container";
import SurfaceReadyMarker from "@/components/ui/surface-ready-marker";
import CorpusBotGapsPanel from "~/components/corpus/corpus-bot-gaps-panel";
import CoverageFormatsPanel from "~/components/corpus/coverage-formats-panel";
import CoverageTotalPanel from "~/components/corpus/coverage-total-panel";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import { useDocumentTitle } from "~/hooks/useDocumentTitle";
import { canViewAdminSection } from "~/lib/adminGating";
import coverageJson from "../../data/corpus-coverage.json";

const COVERAGE = coverageJson as CorpusCoverage;

export default function CoverageRoute() {
    useDocumentTitle("Card coverage");
    const user = useCurrentUser();
    return (
        <PageContainer
            width="narrow"
            title="Card coverage"
            subtitle="How many Magic cards work here. A card is complete when you can play it and the Bot has been seen using it."
        >
            <SurfaceReadyMarker />
            <CoverageTotalPanel counts={COVERAGE.total} />
            <CoverageFormatsPanel formats={COVERAGE.formats} />
            {canViewAdminSection(user) && <CorpusBotGapsPanel />}
        </PageContainer>
    );
}
