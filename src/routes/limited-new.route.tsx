// /limited/new (PRD #5383, issue #5387) — the Limited event setup flow, which
// replaced the create dialog. Layout only; the flow itself is
// `LimitedSetupFlow`. Through the page model (issue #11636).
import { useNavigate } from "@tanstack/react-router";
import { useDocumentTitle } from "~/hooks/useDocumentTitle";
import PageContainer from "~/components/ui/page-container";
import SurfaceReadyMarker from "~/components/ui/surface-ready-marker";
import LimitedSetupFlow from "~/components/limited/limited-setup/limited-setup-flow";

export default function LimitedNewRoute() {
    useDocumentTitle("New Limited Event");
    const navigate = useNavigate();
    return (
        <PageContainer
            title="New Limited Event"
            back={{
                label: "Back to events",
                onBack: () => void navigate({ to: "/limited" }),
            }}
        >
            <SurfaceReadyMarker />
            <LimitedSetupFlow />
        </PageContainer>
    );
}
