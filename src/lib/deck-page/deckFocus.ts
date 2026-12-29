import type { DeckCurveBucket } from "./deckPageModel";
import type { DeckBand, DeckFocus, DeckGroup, DeckRow } from "./deckPageTypes";

export const focusOn = (
    title: string,
    rows: readonly DeckRow[]
): DeckFocus => ({ title, ids: new Set(rows.map((r) => r.cardId)) });

/** Picking a bar of the curve: its cards light up in place, and picking the
 *  same bar again lets go. */
export function toggleBucketFocus(
    focus: DeckFocus | null,
    bucket: DeckCurveBucket
): DeckFocus | null {
    if (focus?.bucket === bucket.index) return null;
    return {
        ...focusOn(`MV ${bucket.label}`, bucket.rows),
        bucket: bucket.index,
    };
}

/** The DOM id of a group in the Piles, where a phone's curve scrolls to. */
export const deckGroupElementId = (
    band: DeckBand["key"],
    group: DeckGroup["key"]
): string => `deck-group-${band}-${group}`;
