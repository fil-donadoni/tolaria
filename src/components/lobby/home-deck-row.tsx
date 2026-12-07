// One titled row of the home's Decks section ("Your decks" / "Presets",
// issue #5344): its count, then the tiles in a horizontal scroller — the row
// scrolls, the page never does.
import type { HomeDeckEntry } from "~/lib/lobbyHome";
import { FORMAT_LABELS } from "@convex/formats";
import DeckTile from "./deck-tile";

interface HomeDeckRowProps {
    title: string;
    entries: readonly HomeDeckEntry[];
    onOpen: (presetId: string) => void;
}

export default function HomeDeckRow({
    title,
    entries,
    onOpen,
}: HomeDeckRowProps) {
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <h3 className="type-label font-semibold text-text-muted">
                {title} · {entries.length}
            </h3>
            {/* The bottom padding is room for a tile's hover shadow inside the
                scroller's clip; the negative margin gives the height back. */}
            <div className="-mb-3 flex gap-2 overflow-x-auto pt-1 pb-4">
                {entries.map((entry) => (
                    <DeckTile
                        key={entry.deck.presetId}
                        variant="shelf"
                        deck={entry.deck}
                        activation={{ kind: "open", onOpen }}
                        meta={
                            entry.matchedCard ? (
                                <span className="text-accent">
                                    Contains {entry.matchedCard}
                                </span>
                            ) : (
                                FORMAT_LABELS[entry.deck.format]
                            )
                        }
                    />
                ))}
            </div>
        </div>
    );
}
