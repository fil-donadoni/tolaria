import { useState } from "react";
import { shuffleWithRng } from "@convex/gre/rng";
import { Button } from "~/components/ui/button";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { OPENING_HAND } from "~/lib/deck-page/drawOdds";
import DeckCardTile from "./deck-card-tile";
import DeckStatsBlock from "./deck-stats-block";

/** The Maindeck as single cards in a random order. A sample, not a game: no
 *  seed to keep, no state to save. */
const shuffledLibrary = (rows: readonly DeckRow[]): string[] =>
    shuffleWithRng(
        rows.flatMap((r) => Array.from({ length: r.count }, () => r.cardId)),
        Math.random
    );

/** Opening hands drawn from the Maindeck, one more card at a time. */
export default function DeckStatsHand({
    rows,
    reader,
}: {
    /** The Maindeck. */
    rows: readonly DeckRow[];
    reader: DeckCardReader;
}) {
    const [library, setLibrary] = useState(() => shuffledLibrary(rows));
    const [size, setSize] = useState(OPENING_HAND);
    // Rows read now, not when dealt: a Tabletop deck's catalogue lands late.
    const hand = library
        .slice(0, size)
        .flatMap((id) => rows.find((r) => r.cardId === id) ?? []);
    const lands = hand.filter((r) => r.isLand).length;
    return (
        <DeckStatsBlock
            title="Sample hand"
            control={
                <span className="ml-auto flex gap-2">
                    <Button
                        variant="ghost"
                        size="regular"
                        disabled={size >= library.length}
                        onClick={() => setSize(size + 1)}
                    >
                        Draw a card
                    </Button>
                    <Button
                        variant="secondary"
                        size="regular"
                        onClick={() => {
                            setLibrary(shuffledLibrary(rows));
                            setSize(OPENING_HAND);
                        }}
                    >
                        New hand
                    </Button>
                </span>
            }
        >
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
                {hand.map((r, i) => (
                    <DeckCardTile
                        key={`${r.cardId}-${i}`}
                        row={r}
                        reader={reader}
                        single
                    />
                ))}
            </div>
            <p className="type-secondary text-text-muted">
                {lands} {lands === 1 ? "land" : "lands"}, {hand.length - lands}{" "}
                spells
            </p>
        </DeckStatsBlock>
    );
}
