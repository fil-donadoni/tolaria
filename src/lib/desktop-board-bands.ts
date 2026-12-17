/** The DESKTOP (and tablet) bands of the board: where the two seat medallions
 *  sit and what the card zones give up for them (issue #13159).
 *
 *  The medallions stand in the LEFT corners, 12 px from both edges, the
 *  opponent's on top and the viewer's at the bottom. A medallion is a fixed
 *  18rem x 7rem box (`seat-medallion.tsx`), so the room it takes is a
 *  constant:
 *
 *  - the hand bands start right of it (12 px margin + 18rem + 12 px gap =
 *    19.5rem), so a full hand shrinks or fans inside its own band and never
 *    slides under the seat;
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
    "absolute left-78 right-[var(--right-piles-w)] top-0 h-[18%]";
export const DESKTOP_OPPONENT_BATTLEFIELD_BAND =
    "absolute left-0 right-0 top-[max(18%,7.75rem)] bottom-1/2";
export const DESKTOP_VIEWER_BATTLEFIELD_BAND =
    "absolute left-0 right-0 top-1/2 bottom-[max(18%,7.75rem)]";
export const DESKTOP_VIEWER_HAND_BAND =
    "absolute left-78 right-[var(--right-piles-w)] bottom-0 h-[18%]";

/** The timed box of revealed cards: a little below the opponent's medallion
 *  (7.75rem to its lower edge + an 8 px gap), on the same left margin. */
export const DESKTOP_REVEAL_BOX_ANCHOR = "left-3 top-33";
