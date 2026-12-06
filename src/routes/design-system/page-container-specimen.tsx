// The page container's specimen (issue #11635), in a file of its own: the
// engagement guard credits a route with the page model when the route or a
// module it imports DIRECTLY renders `PageContainer`
// (`scripts/lib/ui-census.ts`). The design-system page is a reasoned
// exception to the page model; rendering the specimen from the section
// module it imports directly would read as the page itself adopting the
// model and turn that exception stale.
import EmptyState from "@/components/ui/empty-state";
import PageContainer from "@/components/ui/page-container";

export default function PageContainerSpecimen() {
    return (
        <div className="flex h-96 flex-col overflow-hidden">
            <PageContainer
                width="narrow"
                title="Settings"
                subtitle="How the app looks and plays."
            >
                <EmptyState
                    message="Nothing to set yet."
                    description="Preferences appear here as they ship."
                />
            </PageContainer>
        </div>
    );
}
