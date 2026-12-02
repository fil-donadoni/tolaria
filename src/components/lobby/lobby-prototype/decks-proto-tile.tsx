// PROTOTYPE (throwaway) — one deck tile of the redesigned Decks section:
// wide art, colour pips, name, card count, legality.
import type { HomeDeckEntry } from "~/lib/lobbyHome";
import ManaSymbol from "~/components/cards/mana-symbol";
import FeaturedDeckArt from "../featured-deck-art";

type DecksProtoTileProps = {
    entry: HomeDeckEntry;
    onOpen: (presetId: string) => void;
};

export default function DecksProtoTile({ entry, onOpen }: DecksProtoTileProps) {
    const { deck, matchedCard } = entry;
    const count = deck.cards.reduce(
        (n, c) => n + ((c as { count?: number }).count ?? 1),
        0
    );
    return (
        <button
            type="button"
            data-deck-proto-tile
            onClick={() => onOpen(deck.presetId)}
            className="relative overflow-hidden rounded-[var(--panel-radius)] border border-border-strong bg-surface text-left focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
        >
            <span aria-hidden className="block">
                <FeaturedDeckArt
                    featuredCardId={deck.featuredCardId}
                    className="aspect-[16/9] w-full"
                />
            </span>
            {deck.colors.length > 0 && (
                <span className="absolute right-2 top-2 flex gap-0.5 rounded-full bg-black/70 px-1.5 py-1">
                    {deck.colors.map((c) => (
                        <ManaSymbol key={c} symbol={c} className="size-4" />
                    ))}
                </span>
            )}
            <span className="block truncate px-3 pt-2 text-base font-semibold text-parchment">
                {deck.name}
            </span>
            <span className="block truncate px-3 pb-2.5 text-xs text-text-muted">
                {matchedCard ? (
                    <span className="text-accent">Contains {matchedCard}</span>
                ) : (
                    `${count} cards`
                )}
                {!deck.isLegal && (
                    <span className="text-danger-strong"> · Not legal</span>
                )}
            </span>
        </button>
    );
}
