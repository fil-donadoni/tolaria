// The stack item a pending choice belongs to. CR 608.1 — only the object on
// top of the stack resolves, so a choice raised mid-resolution belongs to the
// TOPMOST item carrying its `stackItemId`. Ids are not unique on the stack: an
// activated ability's item carries its source permanent's id, so two
// activations of one permanent share it. A first-match lookup reads the lower
// one, and an answer committed there leaves the resolving item unanswered — it
// raises the same choice again, for ever.
import type { GameState, StackItem } from "./state";

/** Index of the topmost stack item with `stackItemId`, `-1` when none. */
export function choiceStackItemIndex(
    state: GameState,
    stackItemId: string
): number {
    for (let i = state.stack.length - 1; i >= 0; i--) {
        if (state.stack[i].id === stackItemId) return i;
    }
    return -1;
}

/** The topmost stack item with `stackItemId` — the one a pending choice
 *  raised under that id belongs to. */
export function choiceStackItem(
    state: GameState,
    stackItemId: string
): StackItem | undefined {
    const i = choiceStackItemIndex(state, stackItemId);
    return i < 0 ? undefined : state.stack[i];
}
