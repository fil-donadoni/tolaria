import { useMemo } from "react";
import { usePreferredPrints } from "~/hooks/usePreferredPrints";
import { deckAsShown } from "~/lib/deckPrints";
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
                deckAsShown(toPresetLobbyDeck(d), preferredFor)
            ),
        [rows, preferredFor]
    );
}
