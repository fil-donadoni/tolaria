import type { ReactNode } from "react";
import type { LobbyDeck } from "~/lib/deckTypes";
import { cn } from "~/lib/utils";
import { Badge } from "~/components/ui/badge";
import FeaturedDeckArt from "./featured-deck-art";
import type { DeckShelfActivation } from "./deck-tile";

/**
 * The `shelf` variant of the deck tile: art, name, an optional meta line, a
 * selected ring (ADR 0103 §6, issues #2726 and #5344).
 *
 * A SELECT tile's click selects (the gesture the setup flow repeats), and an
 * illegal deck stays blocked (ADR 0036, issue #512): the server rejects a game
 * started on one, so the tile is disabled and flagged rather than allowed to
 * fail at the mutation. Its overflow menu stays live — that is how an illegal
 * deck gets edited back into legality. An OPEN tile's click opens the deck.
 */
export default function DeckTileShelf({
    deck,
    selected,
    activation,
    meta,
    menu,
}: {
    deck: LobbyDeck;
    selected: boolean;
    activation: DeckShelfActivation;
    meta: ReactNode;
    menu: ReactNode;
}) {
    const selecting = activation.kind === "select";
    // The ui-gate board walk's stable hooks (`ensureBoard`,
    // `scripts/ui-gate/surfaces.ts`): a tile cannot be addressed by text — its
    // visible text is the deck NAME.
    const hooks = selecting
        ? { "data-deck-select": "" }
        : { "data-home-deck": deck.presetId };
    // An explicit name for a SELECT tile: the visible text says what the deck
    // IS, not what pressing it does; the visible label stays a substring
    // (WCAG 2.5.3).
    const name = selecting
        ? selected
            ? `${deck.name} — already selected`
            : `Select ${deck.name}`
        : undefined;

    return (
        <div
            data-deck-tile
            data-selected={selected}
            className={cn(
                "lobby-tile relative w-32 shrink-0 overflow-hidden rounded-sm border bg-surface",
                selected ? "border-accent" : "border-border-strong",
                // Red as a whole, like an illegal card; the hover keeps it.
                !deck.isLegal &&
                    "border-danger! bg-danger/20 inset-ring inset-ring-danger"
            )}
        >
            <button
                type="button"
                {...hooks}
                onClick={() =>
                    selecting
                        ? activation.onSelect(deck.presetId)
                        : activation.onOpen(deck.presetId)
                }
                disabled={selecting && (selected || !deck.isLegal)}
                aria-label={name}
                className="block w-full text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-default"
            >
                <div className="overflow-hidden">
                    <div
                        data-tile-art
                        className={cn(
                            !deck.isLegal &&
                                "relative after:absolute after:inset-0 after:bg-danger/40"
                        )}
                    >
                        <FeaturedDeckArt
                            featuredCardId={deck.featuredCardId}
                            dim={selecting && !selected}
                            className="aspect-[16/10] w-full"
                        />
                    </div>
                </div>
                <span className="block truncate px-2 pt-1.5 text-sm text-parchment">
                    {deck.name}
                </span>
                <span className="block truncate px-2 pb-2 text-xs text-text-muted">
                    {meta}
                    {!deck.isLegal && !selecting && (
                        <span className="font-semibold text-parchment">
                            {" "}
                            · Illegal
                        </span>
                    )}
                </span>
            </button>

            {!deck.isLegal && selecting && (
                <Badge
                    variant="destructive"
                    className="pointer-events-none absolute top-1.5 left-1.5 h-auto rounded-sm bg-surface px-1 py-0.5 text-xs text-danger-strong"
                >
                    Illegal
                </Badge>
            )}

            {menu && (
                <div className="absolute top-0.5 right-0.5 z-10">{menu}</div>
            )}
        </div>
    );
}
