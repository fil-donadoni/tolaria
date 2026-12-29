// surface-form: dialog
import { useState } from "react";
import { limitedOriginLabel } from "@convex/limited/limitedOrigin";
import type { LobbyDeck } from "~/lib/deckTypes";
import type { DeckPageView } from "~/lib/deckViewPrefs";
import DeckDetailMeta from "./deck-detail-meta";
import { Button } from "~/components/ui/button";
import { Banner } from "../ui/banner";
import GameDialog from "../ui/game-dialog";
import PageContainer from "../ui/page-container";
import DeckExportButton from "./deck-builder/deck-export-button";
import DeckPageBody from "./deck-page/deck-page-body";
import SurfaceReadyMarker from "../ui/surface-ready-marker";

interface DeckDetailProps {
    deck: LobbyDeck;
    isSelected: boolean;
    onBack: () => void;
    onSelect: () => void;
    onDelete?: () => void;
    /** Opens the deck editor (`/decks/$slug/edit` for a user deck,
     *  `/presets/$slug/edit` for a preset, admin-gated by the route). Absent
     *  for a preset when the viewer isn't an admin — same gate the "My
     *  Decks"/"Preset Decks" panels apply (`lobby.tsx`'s `renderPresetActions`). */
    onEdit?: () => void;
    /** Piles or List: the route's, which keeps it in the URL. */
    view: DeckPageView;
    onViewChange: (view: DeckPageView) => void;
}

export default function DeckDetail({
    deck,
    isSelected,
    onBack,
    onSelect,
    onDelete,
    onEdit,
    view,
    onViewChange,
}: DeckDetailProps) {
    const [confirmDelete, setConfirmDelete] = useState(false);

    // Provenance (issue #2818): where a Limited deck came from, readable
    // without the event. A deck with no recorded origin says so plainly.
    const provenance = deck.limitedOrigin
        ? (limitedOriginLabel(deck.limitedOrigin) ?? "Origin unknown")
        : "Origin unknown";

    return (
        <PageContainer
            width="full"
            title={deck.name}
            back={{ label: "Back", onBack }}
            subtitle={<DeckDetailMeta deck={deck} provenance={provenance} />}
            actions={
                <>
                    <DeckExportButton
                        deck={{
                            cards: deck.cards,
                            sideboard: deck.sideboard ?? [],
                        }}
                    />
                    {onEdit && (
                        <Button
                            size="large"
                            variant="secondary"
                            onClick={onEdit}
                        >
                            Edit
                        </Button>
                    )}
                    {onDelete && (
                        <Button
                            size="large"
                            variant="destructive"
                            onClick={() => setConfirmDelete(true)}
                        >
                            Delete
                        </Button>
                    )}
                    <Button
                        size="large"
                        variant="primary"
                        onClick={onSelect}
                        // The walk seam for this page's primary action
                        // (issue #3650). An attribute, not the visible text:
                        // the plate reads "Play" or "Selected" depending on
                        // whether this deck is the lobby's active one, so a
                        // role+name promise here would name an element that
                        // exists only half the time.
                        data-deck-detail-play=""
                        disabled={isSelected}
                    >
                        {isSelected ? "Selected" : "Play"}
                    </Button>
                </>
            }
        >
            <SurfaceReadyMarker />

            {/* Legality (PRD #2405 D15, issue #2591) — same reasons list the
                Play box's illegal-deck banner shows, so a deck reads
                identically wherever its legality is surfaced. A Manual
                (Cockatrice) deck validates nothing (ADR 0080) and is always
                "legal", so this never renders for one. */}
            {!deck.isLegal && (
                <Banner tone="danger" role="status" aria-live="polite">
                    <p className="font-semibold">
                        This deck is not legal for its format.
                    </p>
                    <ul className="mt-1 flex flex-col gap-0.5">
                        {deck.reasons.map((r) => (
                            <li
                                key={`${r.code}:${r.message}`}
                                className="text-danger-strong/90"
                            >
                                {r.message}
                            </li>
                        ))}
                    </ul>
                </Banner>
            )}

            <DeckPageBody
                key={deck.presetId}
                deck={deck}
                view={view}
                onViewChange={onViewChange}
            />

            <GameDialog
                open={confirmDelete}
                onOpenChange={setConfirmDelete}
                title={`Delete "${deck.name}"?`}
                subtitle="This action cannot be undone."
            >
                <div className="flex justify-end gap-2 mt-4">
                    <Button
                        size="large"
                        variant="secondary"
                        onClick={() => setConfirmDelete(false)}
                    >
                        Cancel
                    </Button>
                    <Button
                        size="large"
                        variant="destructive"
                        onClick={() => {
                            setConfirmDelete(false);
                            onDelete?.();
                        }}
                    >
                        Delete
                    </Button>
                </div>
            </GameDialog>
        </PageContainer>
    );
}
