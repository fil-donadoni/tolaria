import { encodeFilters } from "~/components/lobby/deck-builder/filterSearch";
import { DEFAULT_FILTERS } from "~/components/lobby/deck-builder/useCardSearch";

/** The game route: gameplay and Sideboarding both run inside it, and the
 *  board owns its keyboard — the card search overlay stands down there
 *  (issue #12184). */
export function isCardSearchRoute(pathname: string): boolean {
    return pathname !== "/game";
}

/** The deck builder URL search that opens on `text`: the builder's own
 *  encoder, so its decoder reads it back unchanged. */
export function cardSearchTarget(text: string): Record<string, unknown> {
    return encodeFilters({ ...DEFAULT_FILTERS, text });
}
