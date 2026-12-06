// The contextual bar's action slot (issue #11655, PRD #11621 § F).
//
// An immersive surface that has actions of its own (the deckbuilders: Import,
// Export, format, Stats, Auto-build) used to draw a second header band under
// the shell's contextual bar — two titles, two exits, ~40px nobody could spare.
// Now the surface renders its actions THROUGH the bar: `AppShell` owns the slot
// element's state, `AppContextBar` mounts the element, and `ContextBarActions`
// portals the surface's controls into it. The controls stay React children of
// the surface (state, dialogs and handlers keep living where they were); only
// their DOM home moves.
import { createContext } from "react";

export interface ContextBarSlot {
    /** The element `AppContextBar` mounted for actions, once it has one. */
    element: HTMLElement | null;
    /** Ref callback handed to that element. */
    setElement: (element: HTMLElement | null) => void;
}

/** `null` outside `AppShell` (a surface mounted bare, e.g. in a test): the
 *  actions then render inline where they are written. */
export const ContextBarSlotContext = createContext<ContextBarSlot | null>(null);
