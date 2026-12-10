import { encodeFilters } from "~/components/lobby/deck-builder/filterSearch";
import { DEFAULT_FILTERS } from "~/components/lobby/deck-builder/useCardSearch";

// Its own module, loaded with the overlay: `useCardSearch` reaches the full
// catalogue, which must stay out of the app shell's first bundle
// (`check:bundle`).
/** The deck builder URL search that opens on `text`: the builder's own
 *  encoder, so its decoder reads it back unchanged. */
export function cardSearchTarget(text: string): Record<string, unknown> {
    return encodeFilters({ ...DEFAULT_FILTERS, text });
}
