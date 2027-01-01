import { FORMAT_RULES } from "@convex/formats";
import { deckCounts, type LobbyDeck } from "~/lib/deckTypes";
import ManaSymbol from "../cards/mana-symbol";

/** The deck page's subtitle line (issue #11636): colours, card count and
 *  format, the Limited provenance, the description. */
export default function DeckDetailMeta({
    deck,
    provenance,
}: {
    deck: LobbyDeck;
    /** Where a Limited deck came from, readable without the event. */
    provenance: string;
}) {
    return (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="flex items-center gap-1">
                {deck.colors.map((c) => (
                    <ManaSymbol key={c} symbol={c} />
                ))}
            </span>
            <span className="text-xs">
                {deckCounts(deck).main} cards ·{" "}
                {FORMAT_RULES[deck.format].label}
            </span>
            {deck.format === "limited" && (
                <span className="text-xs" data-deck-provenance="">
                    {provenance}
                </span>
            )}
            {deck.description && <span>{deck.description}</span>}
        </span>
    );
}
