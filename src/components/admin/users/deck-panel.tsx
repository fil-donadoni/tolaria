import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { Panel, PanelBody, PanelHeader } from "@/components/ui/panel";
import { formatName } from "@/lib/adminUsers";
import LimitedArchiveCardList from "../limited-archive-card-list";

/** One deck's list, read-only. */
export default function DeckPanel({
    userId,
    deckId,
}: {
    userId: Id<"users">;
    deckId: string;
}) {
    const deck = useQuery(api.adminUsers.getUserDeck, { userId, deckId });
    if (!deck)
        return (
            <Panel>
                <p className="type-body text-text-muted">
                    {deck === null ? "Deck not found." : "Loading…"}
                </p>
            </Panel>
        );
    return (
        <Panel data-deck-panel={deck._id}>
            <PanelHeader title={deck.name} subtitle={formatName(deck.format)} />
            <PanelBody className="grid gap-6 sm:grid-cols-2">
                <LimitedArchiveCardList heading="Maindeck" cards={deck.cards} />
                {deck.sideboard.length > 0 && (
                    <LimitedArchiveCardList
                        heading="Sideboard"
                        cards={deck.sideboard}
                    />
                )}
            </PanelBody>
        </Panel>
    );
}
