import { useEffect, useMemo } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import DeckDetail from "~/components/lobby/deck-detail";
import LoadingState from "~/components/ui/loading-state";
import PageContainer from "~/components/ui/page-container";
import { useCurrentUser } from "~/hooks/useCurrentUser";
import { useDocumentTitle } from "~/hooks/useDocumentTitle";
import { usePageVisible } from "~/hooks/usePageVisible";
import { useHydratedDecks } from "~/hooks/useHydratedDecks";
import { usePresetLobbyDecks } from "~/hooks/usePresetLobbyDecks";
import { useUserDecks, useUserDeckMutations } from "~/hooks/useUserDecks";
import { canEditPresets } from "~/lib/adminGating";
import { findDeckBySlug } from "~/lib/deckLookup";
import {
    loadDeckPageView,
    saveDeckPageView,
    type DeckPageView,
} from "~/lib/deckViewPrefs";
import { hasCards, type LobbyDeck } from "~/lib/deckTypes";
import { clearDeckPresetId, getStoredDeckPresetId } from "~/lib/session";

export default function DeckDetailRoute() {
    const { slug } = useParams({ from: "/decks/$slug" });
    const { view } = useSearch({ from: "/decks/$slug" });
    const navigate = useNavigate();
    const pageVisible = usePageVisible();

    const presetDecks = useQuery(api.decks.list, pageVisible ? {} : "skip");
    const userDecks = useUserDecks();
    const { remove } = useUserDeckMutations();
    const selectedPresetId = getStoredDeckPresetId();
    const user = useCurrentUser();
    const isAdmin = canEditPresets(user);

    const presets = usePresetLobbyDecks(presetDecks);
    const listed = useMemo<LobbyDeck[]>(
        () => [...(userDecks ?? []), ...presets],
        [presets, userDecks]
    );
    const allDecks = useHydratedDecks(listed, slug);

    const deck = useMemo(
        () => findDeckBySlug(slug, allDecks),
        [slug, allDecks]
    );

    // Above the early returns: the hook must run on every render, and the deck
    // name only exists once both deck queries have landed.
    useDocumentTitle(deck?.name ?? "Deck");

    useEffect(() => {
        if (presetDecks === undefined || userDecks === undefined) return;
        if (deck === null) {
            void navigate({ to: "/", replace: true });
        }
    }, [deck, presetDecks, userDecks, navigate]);

    const goHome = () => void navigate({ to: "/" });

    if (presetDecks === undefined || userDecks === undefined) {
        return (
            <PageContainer
                title="Deck"
                back={{ label: "Back", onBack: goHome }}
            >
                <LoadingState label="Loading the deck" />
            </PageContainer>
        );
    }

    if (!deck) return null;

    // A preset's list row has no cards; the page waits for its own read.
    if (!hasCards(deck)) {
        return (
            <PageContainer
                title={deck.name}
                back={{ label: "Back", onBack: goHome }}
            >
                <LoadingState label="Loading the deck" />
            </PageContainer>
        );
    }

    const handleDelete =
        deck.kind === "user"
            ? () => {
                  if (selectedPresetId === deck.presetId) clearDeckPresetId();
                  void remove({ id: deck.userDeckId }).then(() =>
                      navigate({ to: "/" })
                  );
              }
            : undefined;

    // Edit routes to the same two destinations the "My Decks"/"Preset Decks"
    // panels use (`lobby.tsx`'s `handleEditDeck`/`handleEditPreset`, issue
    // #2591): a user deck always edits; a preset edits only for an admin —
    // the server re-gates via `assertIsAdmin` regardless, this is cosmetic.
    const handleEdit =
        deck.kind === "user"
            ? () =>
                  void navigate({
                      to: "/decks/$slug/edit",
                      params: { slug: deck.presetId },
                  })
            : isAdmin
              ? () =>
                    void navigate({
                        to: "/presets/$slug/edit",
                        params: { slug: deck.presetId },
                    })
              : undefined;

    const handleViewChange = (next: DeckPageView) => {
        saveDeckPageView(next);
        void navigate({
            to: "/decks/$slug",
            params: { slug },
            search: { view: next },
            replace: true,
            resetScroll: false,
        });
    };

    return (
        <DeckDetail
            deck={deck}
            view={view ?? loadDeckPageView()}
            onViewChange={handleViewChange}
            isSelected={false}
            onBack={() => void navigate({ to: "/" })}
            // Play opens the Match setup wizard on this deck (issue #12080):
            // the wizard derives mode and format from the deck and the last
            // setup, so no legacy session key is written.
            onSelect={() =>
                void navigate({
                    to: "/play/constructed",
                    search: { step: "myDeck", deck: deck.presetId },
                })
            }
            onDelete={handleDelete}
            onEdit={handleEdit}
        />
    );
}
