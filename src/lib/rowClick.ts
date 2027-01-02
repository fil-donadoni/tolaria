import type { MouseEvent } from "react";

/** Is this click on a clickable table row the row's own? A link inside it
 *  answers for itself, and a drag that selected text is no click. */
export function isRowClick(event: MouseEvent): boolean {
    if (event.target instanceof Element && event.target.closest("a, button"))
        return false;
    return !window.getSelection()?.toString();
}
