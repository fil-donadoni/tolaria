import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkingDeck } from "./deckBuilderVariant";

/** Trailing-edge delay before an edit reaches the persistence sink. */
const SAVE_DEBOUNCE_MS = 800;

/**
 * The persistence SINK a variant supplies (ADR 0075 §1 — one of the three
 * things a wrapper declares). Given the deck to write and the identity it
 * currently has (a `userDeckId`, a preset slug, or `null` before the first
 * write), it performs the write and returns the identity the deck now has.
 */
export type DeckSaveSink = (
    deck: WorkingDeck,
    identity: string | null
) => Promise<string | null>;

export interface DeckWorkspaceSpec {
    /** Lazy seed, evaluated once (a `useState` initializer). */
    initial: () => WorkingDeck;
    /** Identity the deck already has, or `null` for a deck not yet written. */
    initialIdentity: string | null;
    save: DeckSaveSink;
    /** `false`: nothing is written until `flush`, not even on leaving (a new
     *  Constructed deck, kept on the device until Save, issue #15196). */
    autosave?: boolean;
}

export interface DeckWorkspace {
    deck: WorkingDeck;
    /** A write is in flight — a variant may disable its add affordances. */
    saving: boolean;
    /** Apply an edit and schedule the debounced save. */
    updateDeck: (updater: (deck: WorkingDeck) => WorkingDeck) => void;
    setName: (name: string) => void;
    /** Why the last write failed, or `null`. The edit it carried stays pending,
     *  so the next edit or `flush` writes it again. */
    saveError: unknown;
    /** Write any pending edit NOW and resolve with the resulting identity.
     *  Called before leaving the screen, and on unmount. Rejects when the write
     *  fails, so a caller leaving the screen knows the edit is not saved. */
    flush: () => Promise<string | null>;
    /** Drop the pending edit and return the identity: leaving without saving. */
    discard: () => string | null;
}

/**
 * The deckbuilder's working deck: state, colour derivation, and the debounced
 * autosave with its flush-on-leave (ADR 0075 §1, issue #1623).
 *
 * Both deckbuilder variants ran their own copy of this machinery — the same
 * 800ms trailing debounce, the same pending/timer/in-flight ref triple, the
 * same unmount flush — and they had already drifted: only one of them
 * recomputed colours per edit, only one refused to create a row for an empty
 * deck. Sharing the hook is what makes the save behaviour of every variant the
 * same BY CONSTRUCTION; all that a variant declares is where the bytes go
 * (`save`).
 *
 * The identity lives in a ref, not in state: it changes exactly once (the
 * first write of a brand-new deck) and nothing renders from it, so making it
 * state would re-render the whole screen mid-save for no observable gain.
 * `flush()` returns it instead, which is what a caller leaving the screen
 * needs.
 */
export function useDeckWorkspace({
    initial,
    initialIdentity,
    save,
    autosave = true,
}: DeckWorkspaceSpec): DeckWorkspace {
    const [deck, setDeck] = useState<WorkingDeck>(initial);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState<unknown>(null);

    const identityRef = useRef<string | null>(initialIdentity);
    // Without autosave a deck can be seeded with cards nobody has written yet.
    const pendingRef = useRef<WorkingDeck | null>(
        !autosave && deck.cards.length + deck.sideboard.length > 0 ? deck : null
    );
    const timerRef = useRef<number | null>(null);
    const inflightRef = useRef<Promise<unknown> | null>(null);
    // Bumped by `discard`: a write already in flight cannot be cancelled, but if
    // it fails, the edit it carried was refused by the player and must not return.
    const discardCountRef = useRef(0);
    // The sink is read at flush time through a ref rather than captured in
    // `flush`'s dependencies. A wrapper hands a fresh closure on most renders
    // (it closes over the deck's mutation hooks); if that closure were a
    // dependency, `flush` would be a new function each render and the
    // flush-on-unmount effect below would tear down and re-run — i.e. SAVE —
    // on every render instead of on leaving.
    const saveRef = useRef(save);
    useEffect(() => {
        saveRef.current = save;
    }, [save]);

    const clearTimer = () => {
        if (timerRef.current !== null) {
            window.clearTimeout(timerRef.current);
            timerRef.current = null;
        }
    };

    const flush = useCallback(async (): Promise<string | null> => {
        clearTimer();
        // A loop, because another waiter may start the next write first: a caller
        // leaving the screen must not resolve while that write can still fail.
        while (inflightRef.current) {
            try {
                await inflightRef.current;
            } catch {
                // surfaced by the originating call site
            }
        }
        const pending = pendingRef.current;
        if (!pending) return identityRef.current;
        pendingRef.current = null;
        setSaving(true);
        const discardCount = discardCountRef.current;
        try {
            const promise = saveRef.current(pending, identityRef.current);
            inflightRef.current = promise;
            identityRef.current = await promise;
            setSaveError(null);
        } catch (error) {
            if (discardCount === discardCountRef.current) {
                // A newer edit already holds the whole deck, so it wins.
                pendingRef.current ??= pending;
                setSaveError(error);
            }
            throw error;
        } finally {
            inflightRef.current = null;
            setSaving(false);
        }
        return identityRef.current;
    }, []);

    const discard = useCallback((): string | null => {
        clearTimer();
        discardCountRef.current += 1;
        pendingRef.current = null;
        setSaveError(null);
        return identityRef.current;
    }, []);

    const schedule = useCallback(
        (next: WorkingDeck) => {
            // Never CREATE a row for a deck that has nothing in it: a user who
            // opens the builder and leaves must not leave an empty deck
            // behind. Once the deck exists (identity set) every edit persists,
            // emptying it included.
            const shouldPersist =
                next.cards.length > 0 ||
                next.sideboard.length > 0 ||
                identityRef.current !== null;
            if (!shouldPersist) {
                pendingRef.current = null;
                clearTimer();
                return;
            }
            pendingRef.current = next;
            clearTimer();
            if (!autosave && identityRef.current === null) return;
            timerRef.current = window.setTimeout(() => {
                timerRef.current = null;
                // A rejection is left unhandled on purpose: `saveError` tells the
                // player, and the global handler reports it to Sentry.
                void flush();
            }, SAVE_DEBOUNCE_MS);
        },
        [autosave, flush]
    );

    useEffect(() => {
        const leave = async () => {
            // Without autosave the first write is the player's to ask for. One
            // on its way counts: what was edited since follows it.
            if (!autosave && identityRef.current === null)
                await inflightRef.current;
            if (autosave || identityRef.current !== null) await flush();
        };
        return () => {
            // Nobody is left to tell: the write that failed first has already
            // reached the player and the global error handler.
            leave().catch(() => {});
        };
    }, [autosave, flush]);

    const updateDeck = useCallback(
        (updater: (deck: WorkingDeck) => WorkingDeck) => {
            setDeck((current) => {
                const next = updater(current);
                schedule(next);
                return next;
            });
        },
        [schedule]
    );

    const setName = useCallback(
        (name: string) => updateDeck((d) => ({ ...d, name })),
        [updateDeck]
    );

    return { deck, saving, saveError, updateDeck, setName, flush, discard };
}
