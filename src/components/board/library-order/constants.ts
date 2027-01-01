// Shared geometry for the ordered top-of-library drag picker (scry / surveil /
// ponder). The smooth reorder reuses the HAND's mechanism — pointer capture +
// deferred commit (the dragged DOM node never moves mid-gesture) — NOT a dnd
// library, which is what makes it fluid.
export const CARD_W = 116;
export const CARD_H = Math.round(CARD_W * 1.4); // 5:7-ish, ≈162
/** Responsive readability floor (issue #1765) — the picker shrinks its tile
 *  width down to fit a narrow phone viewport (`fitTileWidth`,
 *  `~/lib/reorder-strip-width`), but never below this. Below it the strip's
 *  own horizontal scroll takes over instead of shrinking further. Phone only
 *  (issue #9813, `libraryStripShrinksAt`): desktop/tablet never shrink. */
export const MIN_CARD_W = 72;
/** 5:7-ish card aspect ratio, applied to whatever tile width the fit picks —
 *  the same ratio `CARD_H` uses at the natural size. */
export function cardHeightFor(cardW: number): number {
    return Math.round(cardW * 1.4);
}
/** Visible width per overlapped card in a zone fan (overlap = CARD_W − REVEAL). */
export const REVEAL = 60;
/** How much the bottom pile tucks UNDER the library's left edge: one pile with
 *  the face-down cards, not a zone beside it. */
export const BOTTOM_OVERLAP = 40;
/** Bigger gap around a DETACHED zone (surveil graveyard, its own dashed box). */
export const GAP_DETACHED = 44;
/** How much the top fan tucks UNDER the library's right edge (Arena fuse). */
export const LIB_OVERLAP = 24;
/** Vertical hover-lift of the card under the pointer while dragging. */
export const LIFT = 12;
/** Pointer travel (px) before a press becomes a drag — mirrors the hand's
 *  DRAG_START_PX so both gestures have the same activation feel. */
export const DRAG_START_PX = 6;

/** Deck mock geometry (`deck-mock.tsx`) — kept here, not in the component
 *  file, so `deckWidthFor` (a plain helper, not a component) doesn't trip
 *  `react-refresh/only-export-components` on a file whose default export is
 *  a component. */
export const DECK_BACKS = 4;
/** px each card-back peeks to the right of the one behind it. */
export const DECK_STEP = 16;

/** Past the old desktop size the fan's own steps grow with the card, so a
 *  bigger card shows the same share of itself. 1 on a phone. */
export function fanScale(cardW: number): number {
    return Math.max(1, cardW / CARD_W);
}

/** Deck mock footprint at a given (possibly responsive, issue #1765) card
 *  width. `layout.ts` and the picker call this directly to compute strip
 *  geometry without mounting React. */
export function deckWidthFor(cardW: number): number {
    return cardW + DECK_STEP * fanScale(cardW) * (DECK_BACKS - 1);
}

/** Everything a landscape phone spends around a card's height: the Focused
 *  Choice's header and footer, the zone labels and the drag lift. */
const SHORT_VIEWPORT_CHROME_Y = 250;

/** PROTOTYPE (issue #15260): on a desktop the cards are as wide as the opening
 *  hand's (seven in a row, 15rem at most), where the height allows. */
export function largeTileWidthAt(viewportW: number, viewportH: number): number {
    return Math.max(
        CARD_W,
        Math.floor(Math.min(240, (viewportW - 96) / 7, (viewportH - 440) / 1.4))
    );
}

/** The tile width a viewport HEIGHT leaves room for: `CARD_W`, less where a
 *  phone held sideways would crop the card, never under `MIN_CARD_W`. */
export function naturalTileWidthAt(viewportH: number): number {
    const fitted = Math.floor((viewportH - SHORT_VIEWPORT_CHROME_Y) / 1.4);
    return Math.min(CARD_W, Math.max(MIN_CARD_W, fitted));
}
