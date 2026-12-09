import type { ReactNode } from "react";
import type { LobbyDeck } from "~/lib/deckTypes";
import { Button } from "~/components/ui/button";
import DeckTile from "./deck-tile";
import { ControlTooltip } from "~/components/ui/control-tooltip";

interface DeckListItemProps {
    deck: LobbyDeck;
    isSelected: boolean;
    onFocus: (presetId: string) => void;
    onSelect?: (presetId: string) => void;
    extraActions?: ReactNode;
}

/** One deck of the join list: the deck tile's `row` variant plus the Select
 *  button this list adds at its trailing edge. */
export default function DeckListItem({
    deck,
    isSelected,
    onFocus,
    onSelect,
    extraActions,
}: DeckListItemProps) {
    return (
        <DeckTile
            variant="row"
            deck={deck}
            selected={isSelected}
            activation={{ kind: "focus", onFocus }}
            actions={
                <>
                    {onSelect && (
                        <ControlTooltip
                            disabledHost={
                                isSelected || !deck.isLegal
                                    ? "inline-flex"
                                    : undefined
                            }
                            label={
                                !deck.isLegal
                                    ? "Deck is illegal for its format"
                                    : isSelected
                                      ? "Already selected"
                                      : "Select deck"
                            }
                            trigger={
                                <Button
                                    variant="primary"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onSelect(deck.presetId);
                                    }}
                                    disabled={isSelected || !deck.isLegal}
                                >
                                    {isSelected ? "Selected" : "Select"}
                                </Button>
                            }
                        />
                    )}
                    {extraActions}
                </>
            }
        />
    );
}
