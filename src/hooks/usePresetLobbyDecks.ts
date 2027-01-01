import { useMemo } from "react";
import { usePreferredPrints } from "~/hooks/usePreferredPrints";
import {
    deckAsShown,
    followsUserPrints,
    type PreferredPrint,
} from "~/lib/deckPrints";
import { toPresetLobbyDeck, type PresetLobbyDeck } from "~/lib/deckTypes";

type PresetRow = Parameters<typeof toPresetLobbyDeck>[0];

/** The presets as this user sees them: their own printing of a card replaces
 *  the preset's (issue #15196). Empty while the query loads. */
export function usePresetLobbyDecks(
    rows: readonly PresetRow[] | undefined
): PresetLobbyDeck[] {
    const { preferredFor } = usePreferredPrints();
    return useMemo(
        () =>
            (rows ?? []).map((d) =>
                withOwnArt(
                    deckAsShown(toPresetLobbyDeck(d), preferredFor),
                    preferredFor
                )
            ),
        [rows, preferredFor]
    );
}

/** A list row has no cards for `deckAsShown` to reprint, so its tile art takes
 *  the user's printing by the Featured Card's name (issue #15505). */
function withOwnArt(deck: PresetLobbyDeck, preferredFor: PreferredPrint) {
    if (deck.cardsLoaded !== false || !deck.featuredCardName) return deck;
    if (!followsUserPrints(deck.format)) return deck;
    const own = preferredFor(deck.featuredCardName);
    return own ? { ...deck, featuredCardId: own.printId } : deck;
}
