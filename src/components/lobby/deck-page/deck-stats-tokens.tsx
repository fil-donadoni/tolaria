import { useMemo } from "react";
import { useTokenPrintsState } from "~/hooks/useTokenPrints";
import { deckTokens } from "~/lib/deck-page/deckTokens";
import type { DeckCard } from "~/types/game";
import DeckStatsBlock from "./deck-stats-block";
import DeckTokenFigure from "./deck-token-figure";

/** The tokens this Maindeck can make, and who makes them. */
export default function DeckStatsTokens({
    cards,
}: {
    cards: readonly DeckCard[];
}) {
    const tokens = useMemo(() => deckTokens(cards), [cards]);
    // Only the makers' printings, and their definitions' for the fallback: no
    // read at all for a deck that makes no token.
    const printIds = useMemo(() => {
        const makers = new Set(tokens.flatMap((t) => t.makerIds));
        return [
            ...new Set(
                cards
                    .filter((c) => makers.has(c.cardId))
                    .flatMap((c) =>
                        c.definitionId ? [c.cardId, c.definitionId] : [c.cardId]
                    )
            ),
        ];
    }, [cards, tokens]);
    const prints = useTokenPrintsState(printIds);
    if (tokens.length === 0) return null;
    return (
        <DeckStatsBlock title={`Tokens it makes (${tokens.length})`}>
            <div className="grid grid-cols-4 gap-3 sm:max-xl:grid-cols-6">
                {tokens.map((token) => (
                    <DeckTokenFigure
                        key={token.key}
                        token={token}
                        prints={prints}
                    />
                ))}
            </div>
        </DeckStatsBlock>
    );
}
