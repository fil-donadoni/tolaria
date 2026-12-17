import {
    fanLayout,
    CARD_HEIGHT,
    CARD_WIDTH,
    type Placement,
} from "./board-layout";

/** The DESKTOP (and tablet) bands of the board: where the two seat medallions
 *  sit and what the card zones give up for them (issue #13159).
 *
 *  The medallions stand in the LEFT corners, 12 px from both edges, the
 *  opponent's on top and the viewer's at the bottom. A medallion is a fixed
 *  18rem x 7rem box (`seat-medallion.tsx`), so the room it takes is a
 *  constant:
 *
 *  - a hand stays centred on the play area and moves right, then shrinks,
 *    only when it would reach the medallion ({@link desktopHandLayout});
 *  - the battlefields start no closer to their edge than the medallion's far
 *    side (12 px + 7rem = 7.75rem). On any board taller than about 690 px the
 *    18% hand band is already deeper than that, so the floor only binds on a
 *    short window.
 *
 *  The classes are literal so Tailwind can see them. */

/** The opponent's medallion: top-left corner. */
export const DESKTOP_OPPONENT_SEAT_ANCHOR = "left-3 top-3";
/** The viewer's medallion: bottom-left corner. */
export const DESKTOP_VIEWER_SEAT_ANCHOR = "left-3 bottom-3";

export const DESKTOP_OPPONENT_HAND_BAND =
    "absolute left-0 right-[var(--right-piles-w)] top-0 h-[18%]";
export const DESKTOP_OPPONENT_BATTLEFIELD_BAND =
    "absolute left-0 right-0 top-[max(18%,7.75rem)] bottom-1/2";
export const DESKTOP_VIEWER_BATTLEFIELD_BAND =
    "absolute left-0 right-0 top-1/2 bottom-[max(18%,7.75rem)]";
export const DESKTOP_VIEWER_HAND_BAND =
    "absolute left-0 right-[var(--right-piles-w)] bottom-0 h-[18%]";

/** The timed box of revealed cards: a little below the opponent's medallion
 *  (7.75rem to its lower edge + an 8 px gap), on the same left margin. */
export const DESKTOP_REVEAL_BOX_ANCHOR = "left-3 top-33";

/** The medallion's right edge, from the board's left edge: the 12 px margin
 *  plus its 18rem. */
export const DESKTOP_SEAT_RIGHT_PX = 300;
/** Where the hand's slots may start: the medallion's right edge plus the room
 *  the tilted outer card needs beyond its upright slot (about 27 px at full
 *  size, less once a full hand has shrunk). */
const HAND_START_PX = DESKTOP_SEAT_RIGHT_PX + 28;

/** The desktop hand fan, clear of the seat medallion in the band's left end.
 *
 *  The fan is fitted to the room right of the medallion, then pulled back
 *  toward the centre of the whole band as far as the medallion allows: a small
 *  hand sits exactly where it would with no medallion there. */
export function desktopHandLayout(opts: {
    count: number;
    width: number;
    baseY: number;
    cardWidth?: number;
    cardHeight?: number;
}): Placement[] {
    const { width, cardWidth = CARD_WIDTH, cardHeight = CARD_HEIGHT } = opts;
    const fan = fanLayout({
        ...opts,
        width: Math.max(width - HAND_START_PX, cardWidth),
        cardWidth,
        cardHeight,
    });
    if (fan.length === 0) return fan;
    const slack = fan[0].x - (cardWidth * fan[0].scale) / 2;
    const shift = HAND_START_PX - Math.min(HAND_START_PX / 2, slack);
    return fan.map((p) => ({ ...p, x: p.x + shift }));
}
