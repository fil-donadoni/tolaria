import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";
import {
    clearNewDeckDraft,
    creationWasRefreshed,
    markCreationLeft,
    markCreationOpen,
    readNewDeckDraft,
    writeNewDeckDraft,
    type DraftOwner,
} from "~/lib/newDeckDraft";

/** The unsaved deck the creation page finds on arrival (issue #15196).
 *  `owner` is `null` when an existing deck is edited: it has no draft. */
export function useFoundDraft(owner: DraftOwner | null) {
    const [found] = useState(() => {
        const draft = owner && readNewDeckDraft(owner);
        if (!owner || !draft) return null;
        // A refresh always gets its deck back. Otherwise an empty one is not
        // worth a question.
        const refreshed = creationWasRefreshed(owner);
        const cards = draft.cards.length + draft.sideboard.length;
        return refreshed || cards > 0 ? { draft, refreshed } : null;
    });
    const [asking, setAsking] = useState(found !== null && !found.refreshed);
    useEffect(() => {
        if (!owner) return;
        markCreationOpen(owner);
        return () => markCreationLeft(owner);
    }, [owner]);
    return {
        draft: found?.draft ?? null,
        /** Came back by a link: continue, or start over? */
        asking,
        answered: useCallback(() => setAsking(false), []),
    };
}

/** Writes the deck down at every edit, until it is saved. */
export function useKeepDraft(owner: DraftOwner | null, deck: WorkingDeck) {
    // What the device already holds, or has no reason to.
    const kept = useRef(deck);
    const saved = useRef(false);
    // A layout effect: a refresh right after the edit must find it.
    useLayoutEffect(() => {
        if (!owner || saved.current || deck === kept.current) return;
        kept.current = deck;
        writeNewDeckDraft(owner, deck);
    }, [owner, deck]);

    /** Drops the draft; `next` is the empty deck that takes its place. */
    const restart = useCallback(
        (next: WorkingDeck) => {
            if (owner) clearNewDeckDraft(owner);
            kept.current = next;
        },
        [owner]
    );
    /** The deck is on the server: the local copy has served its purpose. */
    const settle = useCallback(() => {
        saved.current = true;
        if (owner) clearNewDeckDraft(owner);
    }, [owner]);
    return { restart, settle };
}
