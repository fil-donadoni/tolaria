import { useMemo } from "react";
import EmptyState from "~/components/ui/empty-state";
import LoadingState from "~/components/ui/loading-state";
import PageContainer from "~/components/ui/page-container";
import { Skeleton } from "~/components/ui/skeleton";
import SurfaceReadyMarker from "~/components/ui/surface-ready-marker";
import { useUserDecks } from "~/hooks/useUserDecks";
import { limitedDeckArchiveGroups } from "~/lib/limitedDeckArchive";
import LimitedDeckArchiveGroup from "./limited-deck-archive-group";

const TITLE = "Limited Deck Archive";
const SUBTITLE = "Every Limited deck you own, by the event it comes from.";

/** `/limited/decks` (PRD #8407, issue #8409): every Limited deck the player
 *  owns, by Limited Origin. Reads the live deck list and nothing else, so it
 *  has no state of its own to go stale.
 *
 *  Through the page model (issue #11635): the header stands while the deck
 *  list loads, and the body shows the three states' forms — placeholders in
 *  the shape of an origin group, then the centred empty state or the groups. */
export default function LimitedDeckArchivePage() {
    const decks = useUserDecks();
    const groups = useMemo(
        () =>
            decks === undefined ? undefined : limitedDeckArchiveGroups(decks),
        [decks]
    );

    if (groups === undefined) {
        return (
            <PageContainer title={TITLE} subtitle={SUBTITLE}>
                <LoadingState label="Loading your Limited decks">
                    <Skeleton className="h-3 w-40" />
                    <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
                        <Skeleton className="h-16" />
                        <Skeleton className="h-16" />
                        <Skeleton className="h-16" />
                    </div>
                </LoadingState>
            </PageContainer>
        );
    }

    return (
        <PageContainer title={TITLE} subtitle={SUBTITLE}>
            <SurfaceReadyMarker />
            {groups.length === 0 ? (
                <EmptyState
                    message="No Limited decks yet."
                    description="A deck you build at a Limited event is listed here."
                />
            ) : (
                groups.map((group) => (
                    <LimitedDeckArchiveGroup
                        key={group.origin ?? "unclassified"}
                        group={group}
                    />
                ))
            )}
        </PageContainer>
    );
}
