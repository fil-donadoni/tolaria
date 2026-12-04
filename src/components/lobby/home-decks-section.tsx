// The home's Decks section (PRD #11670, issue #11692): ONE Format at a time,
// chosen in a rail (a strip on a phone) — "mine + presets" of that Format,
// never two Formats together, never a Limited deck (the rail links to their
// archive). Beside the rail: a deck-or-card search and "+ New Deck".
import { useState } from "react";
import { FORMAT_RULES } from "@convex/formats";
import type { FormatId } from "@convex/formats";
import type { LobbyDeck } from "~/lib/deckTypes";
import { resolveShelfFormat } from "~/lib/deckShelfFormats";
import { homeDecks, type HomeDeckEntry } from "~/lib/lobbyHome";
import { getStoredShelfFormat, storeShelfFormat } from "~/lib/session";
import { Button } from "~/components/ui/button";
import DeckFormatRail from "./deck-format-rail";
import HomeDeckRow from "./home-deck-row";

interface HomeDecksSectionProps {
    decks: readonly LobbyDeck[];
    onOpen: (presetId: string) => void;
    /** Opens the builder, seeded with the shelf's Format. */
    onNew: (format: FormatId) => void;
}

export default function HomeDecksSection({
    decks,
    onOpen,
    onNew,
}: HomeDecksSectionProps) {
    // Remembered on this device (#513); a new player lands on the first.
    const [format, setFormat] = useState(() =>
        resolveShelfFormat(getStoredShelfFormat())
    );
    const [query, setQuery] = useState("");
    const { mine, presets } = homeDecks(decks, format, query);
    const groups: [string, HomeDeckEntry[]][] = [
        ["Your decks", mine],
        ["Presets", presets],
    ];
    return (
        <section
            data-home-section="decks"
            aria-labelledby="home-decks-heading"
            className="flex flex-col gap-3"
        >
            <div className="flex items-center justify-between">
                <h2
                    id="home-decks-heading"
                    className="text-[10px] font-semibold uppercase tracking-[0.16em] text-text-muted"
                >
                    Decks
                </h2>
                <Button
                    variant="primary"
                    size="sm"
                    onClick={() => onNew(format)}
                >
                    + New Deck
                </Button>
            </div>
            <div className="flex flex-col gap-4 md:flex-row md:items-start md:gap-5">
                <DeckFormatRail
                    decks={decks}
                    value={format}
                    onChange={(next) => {
                        setFormat(next);
                        storeShelfFormat(next);
                    }}
                />
                <div className="flex min-w-0 flex-1 flex-col gap-3">
                    <input
                        type="search"
                        aria-label="Search decks or cards"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={`Search ${FORMAT_RULES[format].label} decks or a card name…`}
                        className="input-field min-w-0 px-3 py-1.5 text-sm"
                    />
                    {mine.length === 0 && presets.length === 0 ? (
                        <p className="text-xs text-text-disabled">
                            {query
                                ? `No ${FORMAT_RULES[format].label} deck matches "${query}".`
                                : `No ${FORMAT_RULES[format].label} decks yet.`}
                        </p>
                    ) : (
                        groups.map(([title, entries]) =>
                            entries.length === 0 ? null : (
                                <HomeDeckRow
                                    key={title}
                                    title={title}
                                    entries={entries}
                                    onOpen={onOpen}
                                />
                            )
                        )
                    )}
                </div>
            </div>
        </section>
    );
}
