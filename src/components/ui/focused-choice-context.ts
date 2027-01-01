import { createContext, useContext } from "react";

/** TRUE inside a Focused Choice. A card's pinned right-click preview reads it
 *  to dock on the left (issue #15422) instead of sitting beside the card,
 *  where it would cover the cards to choose from. A new choice inherits it by
 *  rendering inside `FocusedChoice`. */
const FocusedChoiceContext = createContext(false);

export const FocusedChoiceProvider = FocusedChoiceContext.Provider;

export function useInFocusedChoice(): boolean {
    return useContext(FocusedChoiceContext);
}
