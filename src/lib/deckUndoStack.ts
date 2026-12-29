import type { WorkingDeck } from "~/components/deckbuilder/deckBuilderVariant";

/** What one undo step restores: the deck's card zones and Column Layout as
 *  they stood BEFORE an add / remove / move. The name is deliberately absent:
 *  undo reverts card gestures, not metadata edits. */
export interface DeckUndoSnapshot {
    cards: WorkingDeck["cards"];
    sideboard: WorkingDeck["sideboard"];
    layout: WorkingDeck["layout"];
    /** Used only when undoing takes the current art out of the deck, as a
     *  printing change does (issue #15196). */
    featuredCardId: WorkingDeck["featuredCardId"];
}

/** Oldest snapshot is dropped past this depth (a session-long editing stack
 *  must not grow without bound). */
export const DECK_UNDO_LIMIT = 100;

/** Newest snapshot LAST. Immutable: every operation returns a new array. */
export type DeckUndoStack = readonly DeckUndoSnapshot[];

export const EMPTY_DECK_UNDO_STACK: DeckUndoStack = [];

export function snapshotDeck(deck: WorkingDeck): DeckUndoSnapshot {
    return {
        cards: deck.cards,
        sideboard: deck.sideboard,
        layout: deck.layout,
        featuredCardId: deck.featuredCardId,
    };
}

/** True when `before` and `after` differ in anything an undo step restores —
 *  a no-op gesture (removing an absent card) must not occupy a step. */
export function deckEditChanged(before: WorkingDeck, after: WorkingDeck) {
    return (
        before.cards !== after.cards ||
        before.sideboard !== after.sideboard ||
        before.layout !== after.layout
    );
}

export function pushUndo(
    stack: DeckUndoStack,
    snapshot: DeckUndoSnapshot
): DeckUndoStack {
    const next = [...stack, snapshot];
    return next.length > DECK_UNDO_LIMIT
        ? next.slice(next.length - DECK_UNDO_LIMIT)
        : next;
}

/** Pops the newest snapshot; `snapshot` is `null` on an empty stack. */
export function popUndo(stack: DeckUndoStack): {
    stack: DeckUndoStack;
    snapshot: DeckUndoSnapshot | null;
} {
    if (stack.length === 0) return { stack, snapshot: null };
    return {
        stack: stack.slice(0, -1),
        snapshot: stack[stack.length - 1],
    };
}

export function applyUndoSnapshot(
    deck: WorkingDeck,
    snapshot: DeckUndoSnapshot
): WorkingDeck {
    const { featuredCardId: art } = deck;
    const stays = !art || snapshot.cards.some((c) => c.cardId === art);
    return { ...deck, ...snapshot, ...(stays && { featuredCardId: art }) };
}

/** Ctrl+Z / Cmd+Z (no Shift: Shift+Z is redo on every platform, unbuilt). */
export function isUndoShortcut(event: {
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
}): boolean {
    return (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "z"
    );
}
