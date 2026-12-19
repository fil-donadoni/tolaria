// The stack item a pending choice belongs to. CR 608.1 — only the object on
// top of the stack resolves, so a choice raised mid-resolution belongs to the
// TOPMOST item carrying its `stackItemId`. Ids are not unique on the stack: an
// activated ability's item carries its source permanent's id, so two
// activations of one permanent share it. A first-match lookup reads the lower
// one, and an answer committed there leaves the resolving item unanswered — it
// raises the same choice again, for ever.

/** Index of the topmost stack item with `stackItemId`, `-1` when none. */
export function choiceStackItemIndex(
    board: { stack: readonly { id: string }[] },
    stackItemId: string
): number {
    for (let i = board.stack.length - 1; i >= 0; i--) {
        if (board.stack[i].id === stackItemId) return i;
    }
    return -1;
}

/** The topmost stack item with `stackItemId` — the one a pending choice
 *  raised under that id belongs to. */
export function choiceStackItem<T extends { id: string }>(
    board: { stack: readonly T[] },
    stackItemId: string
): T | undefined {
    const i = choiceStackItemIndex(board, stackItemId);
    return i < 0 ? undefined : board.stack[i];
}
