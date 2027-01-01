import { useMemo } from "react";
import { useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { usePreferredPrints } from "~/hooks/usePreferredPrints";
import { deckAsShown } from "~/lib/deckPrints";
import { toPresetLobbyDeck, type LobbyDeck } from "~/lib/deckTypes";

/** One Preset Deck with its cards, read by slug, as this user sees it (their
 *  own printings). `undefined` for no slug, a user deck, a slug that is not a
 *  preset, or while the read loads. */
export function useFullPreset(
    slug: string | null | undefined
): LobbyDeck | undefined {
    const row = useQuery(api.decks.getPreset, slug ? { slug } : "skip");
    const { preferredFor } = usePreferredPrints();
    return useMemo(
        () =>
            row ? deckAsShown(toPresetLobbyDeck(row), preferredFor) : undefined,
        [row, preferredFor]
    );
}

/** `decks` with the presets named by `slugs` carrying their cards (issue
 *  #15505): the list rows have none. Two slots, the most a surface opens (a
 *  deck and its opponent's). A slug still loading leaves its row as it is, so
 *  a caller gates on `hasCards` before it sends or lists the cards. */
export function useHydratedDecks(
    decks: readonly LobbyDeck[],
    first: string | null | undefined,
    second?: string | null
): LobbyDeck[] {
    const a = useFullPreset(first);
    const b = useFullPreset(second);
    return useMemo(() => {
        const full = new Map<string, LobbyDeck>();
        for (const d of [a, b]) if (d) full.set(d.presetId, d);
        if (full.size === 0) return [...decks];
        return decks.map((d) =>
            d.kind === "preset" ? (full.get(d.presetId) ?? d) : d
        );
    }, [decks, a, b]);
}
