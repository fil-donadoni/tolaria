/**
 * The card search field a page owns, if any (issue #12184).
 *
 * `Mod` + K opens the global card search overlay — except where the page
 * already shows a card search field (the deck builders), where it focuses
 * and selects that field instead, so a page never wears two search boxes.
 * The field registers itself here while mounted; the shell asks this module,
 * so no route list has to be kept beside the router.
 */
let field: HTMLInputElement | null = null;

/** Register the page's search field; returns the unregister function. */
export function registerCardSearchField(input: HTMLInputElement): () => void {
    field = input;
    return () => {
        if (field === input) field = null;
    };
}

/** Focus and select the registered field. `false` when the page has none. */
export function focusCardSearchField(): boolean {
    if (field === null || !field.isConnected) return false;
    field.focus();
    field.select();
    return true;
}
