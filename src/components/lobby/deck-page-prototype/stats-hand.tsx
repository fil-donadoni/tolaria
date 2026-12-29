// PROTOTYPE — throwaway. Sample opening hands from the Maindeck.
import { useState } from "react";
import { Button } from "~/components/ui/button";
import type { DeckModel, Row } from "./deck-model";
import DeckCardTile from "./deck-card-tile";
import StatsPanel from "./stats-panel";
import type { CardReader } from "./use-card-reader";

function shuffled(rows: readonly Row[]): Row[] {
    const deck = rows.flatMap((r) =>
        Array.from({ length: r.count }, () => ({ ...r, count: 1 }))
    );
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

export default function StatsHand({
    model,
    reader,
}: {
    model: DeckModel;
    reader: CardReader;
}) {
    const [library, setLibrary] = useState(() => shuffled(model.main));
    const [size, setSize] = useState(7);
    const hand = library.slice(0, size);
    const lands = hand.filter((r) => r.isLand).length;
    return (
        <StatsPanel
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
                            setLibrary(shuffled(model.main));
                            setSize(7);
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
                        badge={false}
                    />
                ))}
            </div>
            <p className="type-secondary text-text-muted">
                {lands} {lands === 1 ? "land" : "lands"}, {hand.length - lands}{" "}
                spells
            </p>
        </StatsPanel>
    );
}
