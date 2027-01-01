// Pure geometry for the picker's single horizontal strip:
//   [ second zone (bottom / graveyard) ] [ library mock ] [ top zone ]
// One linear x-axis; a card's ZONE is decided by which side of the library it
// lands on. All positions are strip-local px — no React, no side effects, so the
// drag math is a pure function of committed order + live pointer.
import {
    REVEAL,
    BOTTOM_OVERLAP,
    GAP_DETACHED,
    LIB_OVERLAP,
    deckWidthFor,
    fanScale,
} from "./constants";

export type Zone = "second" | "top";

export type StripLayout = {
    /** Center x of the library mock (the top/second divider for hit-testing). */
    libCenter: number;
    /** Left x of the library mock (for absolute placement). */
    libStart: number;
    /** Left x of the top zone (for the accent zone box). */
    topStart: number;
    /** Total strip width (drives the container + the drag clamp). */
    stripW: number;
    /** Left x and reserved width of the second zone (for the dashed box). */
    secondStart: number;
    secondSlotW: number;
    /** Center x of the card at `index` within `zone`. */
    center: (zone: Zone, index: number) => number;
};

/** Visual width of a `n`-card overlapped fan at tile width `cardW` (0 for an
 *  empty fan). */
function zoneWidth(n: number, cardW: number): number {
    return n <= 0 ? 0 : (n - 1) * REVEAL * fanScale(cardW) + cardW;
}

export function computeLayout(
    secondCount: number,
    topCount: number,
    hasSecond: boolean,
    detached: boolean,
    /** Detach the RIGHT zone from the library mock (distribute HAND, QA
     *  Narset): a real gap replaces the fused under-deck tuck, so the hand
     *  zone never reads as "top of library". */
    detachRight: boolean,
    /** Tile width (issue #1765) — responsive, fitted by the caller
     *  (`fitTileWidth`, `~/lib/reorder-strip-width`) to the live viewport, so
     *  no hardcoded card size lives in this geometry. */
    cardW: number
): StripLayout {
    const secondStart = 0;
    // Reserve at least one card of room so an EMPTY second zone is still a real,
    // visible drop target (and the library doesn't slam against x=0).
    const secondSlotW = hasSecond
        ? Math.max(zoneWidth(secondCount, cardW), cardW)
        : 0;
    const gapL = hasSecond
        ? detached
            ? GAP_DETACHED
            : -BOTTOM_OVERLAP * fanScale(cardW)
        : 0;
    const libStart = secondSlotW + gapL;
    const deckW = deckWidthFor(cardW);
    const libCenter = libStart + deckW / 2;
    // The top fan tucks under the library's right edge (Arena fuse) — unless
    // the right zone is detached (distribute HAND).
    const topStart = detachRight
        ? libStart + deckW + GAP_DETACHED
        : libStart + deckW - LIB_OVERLAP * fanScale(cardW);
    const stripW = topStart + Math.max(zoneWidth(topCount, cardW), cardW);

    const center = (zone: Zone, index: number): number => {
        const start = zone === "second" ? secondStart : topStart;
        return start + index * REVEAL * fanScale(cardW) + cardW / 2;
    };

    return {
        libCenter,
        libStart,
        topStart,
        stripW,
        secondStart,
        secondSlotW,
        center,
    };
}

/** Room beside the strip: a detached zone's box, or the grown dragged card. */
const EDGE_DETACHED = 12;
const EDGE = 4;

/** `computeLayout` inside a box as wide as the WIDEST split of `total` cards,
 *  its content centred. The box never resizes while a card changes zone, so it
 *  never jumps under the pointer nor overflows while its cards still travel
 *  (issue #15260). */
export function stripLayout(
    total: number,
    secondCount: number,
    topCount: number,
    hasSecond: boolean,
    detached: boolean,
    detachRight: boolean,
    cardW: number
): StripLayout {
    const at = (second: number, top: number) =>
        computeLayout(second, top, hasSecond, detached, detachRight, cardW);
    const content = at(secondCount, topCount);
    const stripW =
        at(0, total).stripW +
        2 * (detached || detachRight ? EDGE_DETACHED : EDGE);
    const inset = (stripW - content.stripW) / 2;
    return {
        ...content,
        libCenter: content.libCenter + inset,
        libStart: content.libStart + inset,
        topStart: content.topStart + inset,
        secondStart: content.secondStart + inset,
        stripW,
        center: (zone, index) => content.center(zone, index) + inset,
    };
}

/** Count how many resting slot centers sit left of the pointer → insertion index
 *  for a card dropped at `pointerX` into a zone of `count` cards. */
export function insertionIndex(
    layout: StripLayout,
    zone: Zone,
    count: number,
    pointerX: number
): number {
    let i = 0;
    while (i < count && layout.center(zone, i) < pointerX) i++;
    return i;
}
