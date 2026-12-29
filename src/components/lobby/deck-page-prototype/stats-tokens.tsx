// PROTOTYPE — throwaway. The tokens this deck can make, and who makes them.
import { useMemo } from "react";
import TokenPlaceholder from "~/components/cards/token-placeholder";
import { useTokenPrintsState } from "~/hooks/useTokenPrints";
import type { LobbyDeck } from "~/lib/deckTypes";
import { getImageUrl } from "~/lib/images";
import { resolveTokenPrintId } from "~/lib/tokenArt";
import { deckTokens } from "./deck-tokens";
import StatsPanel from "./stats-panel";

export default function StatsTokens({ deck }: { deck: LobbyDeck }) {
    const tokens = useMemo(() => deckTokens(deck.cards), [deck.cards]);
    const prints = useMemo(
        () => [
            ...new Set(
                deck.cards.flatMap((c) =>
                    c.definitionId ? [c.cardId, c.definitionId] : [c.cardId]
                )
            ),
        ],
        [deck.cards]
    );
    const index = useTokenPrintsState(tokens.length > 0 ? prints : undefined);
    if (tokens.length === 0) return null;
    return (
        <StatsPanel title={`Tokens it makes (${tokens.length})`}>
            <div className="grid grid-cols-4 gap-3 sm:max-xl:grid-cols-6">
                {tokens.map(({ spec, sourceId, makers }) => {
                    const print =
                        spec.imagePrintId ??
                        resolveTokenPrintId(sourceId, spec.name, index);
                    return (
                        <figure
                            key={`${spec.name}-${spec.power}-${spec.toughness}`}
                        >
                            <div className="relative aspect-5/7 w-full overflow-hidden card-corner">
                                {print ? (
                                    <img
                                        src={getImageUrl(print)}
                                        alt={`${spec.name} token`}
                                        loading="lazy"
                                        className="size-full object-cover"
                                    />
                                ) : (
                                    <TokenPlaceholder
                                        name={spec.name}
                                        types={spec.types}
                                        subtypes={spec.subtypes}
                                        power={spec.power}
                                        toughness={spec.toughness}
                                    />
                                )}
                            </div>
                            <figcaption className="mt-1 type-secondary text-text-muted">
                                <span className="text-text">{spec.name}</span>{" "}
                                from {makers.join(", ")}
                            </figcaption>
                        </figure>
                    );
                })}
            </div>
        </StatsPanel>
    );
}
