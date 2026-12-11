// /play/constructed (PRD #5334, issue #5340) — the Constructed setup flow.
// Layout only; the flow itself is `MatchSetupFlow`. Reached from the lobby's
// Constructed tile. Through the page model (issue #11636): ground, width,
// padding and the one header come from `PageContainer`.
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useDocumentTitle } from "~/hooks/useDocumentTitle";
import PageContainer from "~/components/ui/page-container";
import SurfaceReadyMarker from "~/components/ui/surface-ready-marker";
import MatchSetupFlow from "~/components/lobby/match-setup/match-setup-flow";

export default function MatchSetupRoute() {
    useDocumentTitle("Constructed");
    const navigate = useNavigate();
    const { step, deck } = useSearch({ from: "/play/constructed" });
    return (
        <PageContainer
            title="Constructed"
            back={{
                label: "Back to lobby",
                onBack: () => void navigate({ to: "/" }),
            }}
        >
            <SurfaceReadyMarker />
            <MatchSetupFlow entryStep={step} entryDeckId={deck} />
        </PageContainer>
    );
}
