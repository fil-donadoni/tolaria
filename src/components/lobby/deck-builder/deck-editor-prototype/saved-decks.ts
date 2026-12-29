// PROTOTYPE — decks saved from New Deck. The shipped editor writes them to the
// server, which takes an illegal or unfinished deck already; here they stay in
// localStorage and are listed after the user's real ones.
import { useMemo, useState } from "react";
import { useUserDecks } from "~/hooks/useUserDecks";
import { computeDeckColors } from "~/lib/deckColors";
import { toUserLobbyDeck, type UserLobbyDeck } from "~/lib/deckTypes";
import type { NewDeckDraft } from "./new-deck-draft";

const KEY = "tolaria:proto:savedDecks";
type Saved = Record<string, NewDeckDraft>;

function read(): Saved {
    try {
        return JSON.parse(localStorage.getItem(KEY) ?? "{}") ?? {};
    } catch {
        return {};
    }
}
const write = (all: Saved) => {
    try {
        localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
        // Full or blocked storage: nothing kept.
    }
};

export const isSavedDeck = (id: string | undefined): id is string =>
    Boolean(id?.startsWith("proto-"));

/** Never asks whether the deck is legal or complete. */
export function saveDeck(deck: NewDeckDraft, id = `proto-${Date.now()}`) {
    write({ ...read(), [id]: deck });
    return id;
}
export function deleteSavedDeck(id: string) {
    const all = read();
    delete all[id];
    write(all);
}

/** `useUserDecks`, and the decks saved by the prototype. */
export function useProtoUserDecks(): UserLobbyDeck[] | undefined {
    const decks = useUserDecks();
    const [saved] = useState(read);
    return useMemo(
        () =>
            decks && [
                ...decks,
                ...Object.entries(saved).map(([id, d]) =>
                    toUserLobbyDeck({
                        _id: id,
                        name: d.name,
                        format: d.format,
                        colors: computeDeckColors(d.main),
                        cards: d.main,
                        sideboard: d.side,
                        featuredCardId: d.art ?? undefined,
                    } as unknown as Parameters<typeof toUserLobbyDeck>[0])
                ),
            ],
        [decks, saved]
    );
}
