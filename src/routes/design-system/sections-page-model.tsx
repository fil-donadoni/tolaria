// Page model (PRD #11621 §E, page models 1 and 5; issue #11635): the page
// container with its one header, and the three state forms — empty, loading,
// error — in the form the owner ruled on in the component gallery (issue
// #11664, row L). Each specimen renders the live component.
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/ui/empty-state";
import ErrorState from "@/components/ui/error-state";
import LoadingState from "@/components/ui/loading-state";
import PageHeader from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import PageContainerSpecimen from "./page-container-specimen";
import { Section, Specimen } from "./lib";

const noop = () => {};

export function PageModelSection() {
    return (
        <Section
            id="page-model"
            index="22"
            title="Page model — container, header, states"
            blurb="Every non-admin page renders through the page container: the ambient ground, one of three widths (narrow for a column of forms, wide for grids, full for a deck beside its preview column), the one padding, and exactly one header with four slots — title, subtitle, back, actions. The body shows content or one of three states: empty (centred in its container: a line, a hint, at most one action), loading (placeholders in the shape of what will arrive, no text), error (what failed and a retry)."
        >
            <Specimen
                tone="next"
                label="Page header — title, subtitle, back, actions"
                note="Actions wrap under the title on a narrow viewport."
            >
                <PageHeader
                    title="Limited Deck Archive"
                    subtitle="Every Limited deck you own, by the event it comes from."
                    back={{ label: "Back to Limited", onBack: noop }}
                    actions={
                        <>
                            <Button variant="secondary">Import</Button>
                            <Button>
                                <Plus aria-hidden /> New deck
                            </Button>
                        </>
                    }
                />
            </Specimen>
            <Specimen
                tone="next"
                label="Page container — ground, width, padding, header, an empty body"
                note="The body owns the height under the header, so the empty state sits in the middle of the page."
            >
                <PageContainerSpecimen />
            </Specimen>
            <Specimen tone="next" label="Empty, loading, error — one form each">
                <div className="grid gap-4 sm:grid-cols-3">
                    <div className="flex h-44 flex-col">
                        <EmptyState
                            message="No Modern decks yet."
                            description="Build one, or start from a preset."
                            action={
                                <Button size="small">
                                    <Plus aria-hidden /> New deck
                                </Button>
                            }
                        />
                    </div>
                    <div className="flex h-44 flex-col">
                        <LoadingState label="Loading your decks">
                            <Skeleton className="h-20 w-full" />
                            <Skeleton className="h-3 w-2/3" />
                            <Skeleton className="h-3 w-1/3" />
                        </LoadingState>
                    </div>
                    <div className="flex h-44 flex-col">
                        <ErrorState
                            message="Could not load your decks."
                            action={
                                <Button variant="secondary" size="small">
                                    Try again
                                </Button>
                            }
                        />
                    </div>
                </div>
            </Specimen>
        </Section>
    );
}
