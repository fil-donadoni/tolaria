import { createContext, useContext } from "react";

/** What a trigger (the header icon, the bottom-nav item) needs of the card
 *  search overlay (issue #12184). */
export interface CardSearchControls {
    /** Open the overlay — or, on a page that owns a card search field,
     *  focus and select that field instead. A no-op on the game route. */
    request: () => void;
}

export const CardSearchContext = createContext<CardSearchControls>({
    request: () => {},
});

/** The one shared open state behind every card-search trigger. */
export function useCardSearchControls(): CardSearchControls {
    return useContext(CardSearchContext);
}
