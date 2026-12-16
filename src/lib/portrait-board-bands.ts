import type { CSSProperties } from "react";
import {
    ABOVE_CONTROLLER_BAR,
    CONTROLLER_BAR_CLEARANCE_EXPR,
} from "./controller-bar-metrics";

/** The PORTRAIT vertical budget of the board (#1760).
 *
 *  Portrait stacks four bands between the top edge and the bottom bar:
 *
 *      ┌──────────────────────────┐ 0
 *      │ opponent hand strip      │ ─ hand band
 *      ├──────────────────────────┤
 *      │ opponent battlefield     │
 *      ├──────────────────────────┤ ← midline
 *      │ viewer battlefield       │
 *      ├──────────────────────────┤
 *      │ viewer hand strip        │ ─ hand band
 *      ├──────────────────────────┤ ← bar clearance
 *      │ controller bottom bar    │
 *      └──────────────────────────┘ 100%
 *
 *  The bug this module exists to kill: the bands used to be INDEPENDENT fixed
 *  percentages (`top-1/2 h-[32%]` for the viewer battlefield) while the hand
 *  strip floated bottom-anchored above the bar. Nothing tied the two together,
 *  so on a phone the viewer battlefield ran ~140px PAST the top of the hand and
 *  the back row — lands and other noncreatures, centred at
 *  {@link BACK_CENTER_Y_FRAC} of the band — rendered UNDER the hand strip.
 *  With a full hand (7+ cards, where the strip is opaque edge to edge) those
 *  lands could not be tapped for mana at all.
 *
 *  The fix is an explicit budget rather than four unrelated numbers. Every band
 *  is expressed against the two real inputs — the hand strip's height and the
 *  bar's MEASURED clearance ({@link CONTROLLER_BAR_CLEARANCE_EXPR}, #1759) —
 *  and published as CSS custom properties on the board root, so the bands are
 *  arithmetically forced to tile:
 *
 *  - the viewer battlefield's bottom inset is `clearance + hand band`, i.e.
 *    it STOPS exactly where the hand strip starts. It cannot run under the
 *    hand however tall the bar has grown, and it shrinks (the battlefield's
 *    own `bandedRowsLayout` rescales its rows to the height it is given)
 *    instead of hiding its back row.
 *  - the midline moves UP by half of the clearance, so both battlefields
 *    still get the SAME height even though only the viewer's own inset
 *    carries the bar. Without that the viewer's half would pay for the bar
 *    alone and end up shorter than the opponent's.
 *  - the two hand strips are separate bands (the opponent's is smaller —
 *    backs only), so the midline also folds in half of the hand-band
 *    DIFFERENCE: `50% - (clearance + viewer hand - opponent hand) / 2`.
 *
 *  No band is reserved for seat chrome (issue #13112): on a phone the viewer's
 *  seat is a ring IN the bar (`controller-life-tab.tsx`) and the opponent's a
 *  ring at the end of their own hand strip, which gives up
 *  {@link PORTRAIT_OPPONENT_SEAT_W} for it.
 *
 *  Values are CSS custom properties (not inline `top`/`bottom`) for the same
 *  reason `--right-piles-w` is: the classes stay literal so Tailwind can see
 *  them, and one shared variable can be read by chrome that must follow a
 *  band boundary without re-deriving it — the stack chip follows the
 *  midline, the viewer's floating seat chrome (mana pool, granted
 *  abilities) follows the hand band's top edge.
 *  Landscape/desktop keep their own classes — this budget is portrait-only. */

/** Height of one hand strip (both seats). A percentage of the board so the
 *  strip scales with the viewport; large enough for the portrait hand's fixed
 *  card height on a phone, and hand-size INDEPENDENT — a 7-card hand scrolls
 *  horizontally ({@link portraitHandScrolls}) rather than growing the strip, so
 *  the reservation below is correct for every hand size. */
export const PORTRAIT_HAND_BAND_H = "16%";

/** Height of the VIEWER's hand strip — the reservation every band above it
 *  honours. */
export const PORTRAIT_HAND_BAND_VAR = "--portrait-hand-h";

/** Height of the OPPONENT's hand strip (#1875). The two strips used to share
 *  {@link PORTRAIT_HAND_BAND_H}, but the opponent's hand only ever renders
 *  card BACKS — a count, nothing readable — so a viewer-sized band wasted
 *  ~7% of the board on it. The freed difference is folded into the midline
 *  split ({@link portraitBandVars}) exactly the way the bar clearance
 *  already is, so BOTH battlefields grow by half of it and
 *  the equal-battlefield invariant holds unchanged. The backs scale down with
 *  the band via {@link portraitHandMetrics}'s `seat` parameter — they are
 *  presentational (never interactive), so no 44px touch floor applies. */
export const PORTRAIT_OPP_HAND_BAND_H = "9%";
export const PORTRAIT_OPP_HAND_BAND_VAR = "--portrait-opp-hand-h";
/** Top of the viewer's half = bottom of the opponent's. Shifted up by half of
 *  the bar clearance (and the hand-band difference) so both battlefields stay
 *  equal even though only the viewer's inset carries the bar. */
export const PORTRAIT_MIDLINE_VAR = "--portrait-midline";
/** Bottom inset of the opponent battlefield (the midline, from the bottom). */
export const PORTRAIT_OPPONENT_BF_BOTTOM_VAR = "--portrait-opp-bf-bottom";
/** Bottom inset of the viewer battlefield: bar clearance + the hand band. */
export const PORTRAIT_VIEWER_BF_BOTTOM_VAR = "--portrait-viewer-bf-bottom";

/** Where the viewer's floating seat chrome (mana pool, granted abilities)
 *  anchors in portrait: the hand band's top edge, measured from the bottom. */
export const PORTRAIT_VIEWER_CHROME_BOTTOM_VAR =
    "--portrait-viewer-chrome-bottom";

/** The band budget, as custom properties for the board root. Applied
 *  unconditionally (the values are inert unless a portrait band class reads
 *  them), alongside `--right-piles-w`. */
export function portraitBandVars(): CSSProperties {
    // The midline folds in HALF of every asymmetric reservation so the two
    // battlefields stay equal: the bar clearance exists only on the viewer's
    // side, and so does the hand-band DIFFERENCE (`var(hand) -
    // var(opp-hand)`, the viewer's strip being the taller one). Derivation:
    // with battlefields tiling flush at the midline, equality requires
    //   midline = 50% - (clearance + viewerHand - oppHand) / 2
    return {
        [PORTRAIT_HAND_BAND_VAR]: PORTRAIT_HAND_BAND_H,
        [PORTRAIT_OPP_HAND_BAND_VAR]: PORTRAIT_OPP_HAND_BAND_H,
        [PORTRAIT_MIDLINE_VAR]: `calc(50% - (${CONTROLLER_BAR_CLEARANCE_EXPR} + var(${PORTRAIT_HAND_BAND_VAR}) - var(${PORTRAIT_OPP_HAND_BAND_VAR})) / 2)`,
        [PORTRAIT_OPPONENT_BF_BOTTOM_VAR]: `calc(50% + (${CONTROLLER_BAR_CLEARANCE_EXPR} + var(${PORTRAIT_HAND_BAND_VAR}) - var(${PORTRAIT_OPP_HAND_BAND_VAR})) / 2)`,
        [PORTRAIT_VIEWER_CHROME_BOTTOM_VAR]: `calc(${CONTROLLER_BAR_CLEARANCE_EXPR} + var(${PORTRAIT_HAND_BAND_VAR}))`,
        [PORTRAIT_VIEWER_BF_BOTTOM_VAR]: `calc(${CONTROLLER_BAR_CLEARANCE_EXPR} + var(${PORTRAIT_HAND_BAND_VAR}))`,
    } as CSSProperties;
}

/** Width the opponent's hand strip gives up at its right end for their seat
 *  ring (issue #13112): the piles column (`right-2`, 44px chips) plus a 4px
 *  gap, the 44px ring, and 8px of air before the cards — so neither the ring
 *  nor the piles ever cover a card back. */
export const PORTRAIT_OPPONENT_SEAT_W = "6.75rem";

/** Opponent hand strip — the top edge, at its OWN (smaller) band, ending
 *  {@link PORTRAIT_OPPONENT_SEAT_W} short of the right edge. */
export const PORTRAIT_OPPONENT_HAND_BAND =
    "absolute left-0 right-[6.75rem] top-0 h-[var(--portrait-opp-hand-h)]";

/** The opponent's seat ring (issue #13112): at the end of their hand strip,
 *  4px left of the piles column (`right-14` = 56px = the column's 8px edge
 *  offset + its 44px chips + 4px), vertically centred in the hand band. */
export const PORTRAIT_OPPONENT_SEAT_ANCHOR =
    "right-14 top-[calc(var(--portrait-opp-hand-h)/2)] -translate-y-1/2";

/** Opponent battlefield — from under its hand strip down to the midline. */
export const PORTRAIT_OPPONENT_BATTLEFIELD_BAND =
    "absolute left-0 right-0 top-[var(--portrait-opp-hand-h)] bottom-[var(--portrait-opp-bf-bottom)]";

/** Viewer battlefield — from the midline down to the TOP of the hand strip.
 *  Bottom-anchored, never a fixed height: that is the whole fix for #1760. */
export const PORTRAIT_VIEWER_BATTLEFIELD_BAND =
    "absolute left-0 right-0 top-[var(--portrait-midline)] bottom-[var(--portrait-viewer-bf-bottom)]";

/** Viewer hand strip — still anchored to the bar's measured height (#1759);
 *  its height is now the shared band the battlefield above reserves. */
export const PORTRAIT_VIEWER_HAND_BAND = `absolute left-0 right-0 ${ABOVE_CONTROLLER_BAR} h-[var(--portrait-hand-h)]`;

/** For board chrome that must sit ON the midline (stack chip) rather than at
 *  the geometric half of the viewport. */
export const PORTRAIT_MIDLINE_TOP = "top-[var(--portrait-midline)]";

/** Height of the tappable stack CHIP button itself (`min-h-11` in
 *  `pile-chip.tsx`, the #1770 44px touch-target floor) — the input the
 *  narrow stack PANEL's own top offset below is derived from (issue #1816
 *  review fixup finding 2). */
export const PORTRAIT_STACK_CHIP_H_PX = 44;
/** Deliberate visual/tap clearance between the chip's bottom edge and the
 *  panel's top edge — a fixed gap, not a fudge. */
export const PORTRAIT_STACK_PANEL_GAP_PX = 8;
/** How far PAST the midline the narrow stack panel's top edge sits (issue
 *  #1816 review fixup finding 2). The stack chip straddles the midline
 *  (`-translate-y-1/2` on a `${PORTRAIT_MIDLINE_TOP}` box in
 *  `board-portrait-chips.tsx`) — it occupies
 *  `[midline - H/2, midline + H/2]`. The narrow panel used to start AT the
 *  midline itself (the same {@link PORTRAIT_MIDLINE_TOP}) and, mounting
 *  LATER in the DOM at the same `z-chip` tier, painted over the chip's
 *  bottom half — leaving only ~22px of the chip's 44px tappable, under the
 *  touch-target floor. Pushing the panel's top down past the chip's own
 *  bottom edge PLUS a gap clears the whole chip instead. */
export const PORTRAIT_STACK_PANEL_TOP_OFFSET_PX =
    PORTRAIT_STACK_CHIP_H_PX / 2 + PORTRAIT_STACK_PANEL_GAP_PX;
/** The narrow stack panel's `top` class — the LITERAL Tailwind arbitrary
 *  value, never template-built from the pieces above. Tailwind's JIT scanner
 *  greps SOURCE TEXT for literal class occurrences and cannot see through a
 *  `${}` interpolation — the exact bug `NARROW_BOTTOM_CLASS` in
 *  `game-stack.tsx` used to have (issue #1816 review fixup finding 6). At the
 *  16px root this module assumes throughout, 30px is exactly 1.875rem —
 *  `game-stack-narrow.test.tsx` asserts that arithmetic against
 *  {@link PORTRAIT_STACK_PANEL_TOP_OFFSET_PX} so the two can't silently drift
 *  apart. */
export const PORTRAIT_STACK_PANEL_TOP =
    "top-[calc(var(--portrait-midline)+1.875rem)]";

/** The viewer's floating seat chrome in portrait (mana pool, granted
 *  abilities): pinned to the hand band's top edge, growing upward. */
export const PORTRAIT_VIEWER_CHROME_BOTTOM =
    "bottom-[var(--portrait-viewer-chrome-bottom)]";

// NOTE (#1815 review fixup): an earlier revision of this module published
// `PORTRAIT_VIEWER_CHIPS_BOTTOM` to anchor the viewer's pile-chip row just
// above the hand band, ON THE BOARD. Reviewed and reverted: on a 667×106
// phone the reserved band for a foldable-safe inset tops out at ~37px, while
// the chip row (min-h-11 = 44px) does not fit there without starving the
// battlefield's own card-width floor (≥44px, enforced below) — the row would
// sit ON TOP of the back battlefield row instead of above it, reopening the
// #1760 bug class from a new angle. The viewer's chips now render INLINE in
// the controller bottom bar instead (`controller-bottom-bar.tsx`,
// `board-pile-chips.tsx`'s `compact` mode) — zero extra vertical budget,
// zero overlap with the battlefield, at the cost of asymmetry with the
// opponent's board-level row (documented at the call site).

// ── Portrait hand card metrics (#336, #1770 follow-up from #1790) ──────────
//
// `BoardHandPortrait` used to hard-code a 76px card width — 106.4px tall at
// the standard 5:7 ratio — regardless of the hand band's actual height. That
// is correct only when the band is at least as tall as the card: the band is
// a flat {@link PORTRAIT_HAND_BAND_H} (16%) of the BOARD height, so below
// `106.4 / 0.16 ≈ 665px` (an iOS small viewport, e.g. an iPhone SE in
// Safari's compact toolbar state) the fixed card overflowed the band's TOP
// edge by 10-18px, leaking onto the back row underneath — the exact zone
// #1760 already fixed once, reopened from the other direction. Deriving the
// card's footprint from the SAME band height this module already publishes
// closes it: the card can never be taller than the band that hosts it.

/** The portrait hand's card width above the band-height floor (px) — the
 *  historical fixed size, now a ceiling rather than a constant. */
export const PORTRAIT_HAND_CARD_W_MAX = 76;
/** Overlap between adjacent cards, as a fraction of card width (26/76 at the
 *  historical fixed size) — scales with the derived width instead of staying
 *  a fixed px that would look wrong at a shrunk card size. */
export const PORTRAIT_HAND_OVERLAP_FRAC = 26 / 76;

export type PortraitHandMetrics = {
    /** Card width (px). Height follows from the standard 5:7 aspect ratio. */
    cardWidth: number;
    /** Overlap between adjacent cards (px). */
    overlap: number;
};

/** Derive the portrait hand's card width (and its overlap) from the board
 *  height, so the card's height — `cardWidth * 7/5` — never exceeds the hand
 *  band's actual height. Pure: the same `boardHeight` always yields the same
 *  metrics, mirroring {@link landscapeCardMetrics}'s derivation for the
 *  landscape-compact hand/battlefield footprint.
 *
 *  `seat` (#1875): the opponent's strip is a smaller band
 *  ({@link PORTRAIT_OPP_HAND_BAND_H} vs {@link PORTRAIT_HAND_BAND_H}), so its
 *  backs derive from THAT band — same math, different fraction. Deriving from
 *  the band the card actually lives in is the whole point of this function
 *  (#1790: a card sized for a different band overflows its own). */
export function portraitHandMetrics(
    boardHeight: number,
    seat: "viewer" | "opponent" = "viewer"
): PortraitHandMetrics {
    const bandH =
        seat === "opponent" ? PORTRAIT_OPP_HAND_BAND_H : PORTRAIT_HAND_BAND_H;
    const bandHeightPx = boardHeight * (parseFloat(bandH) / 100);
    // width <= bandHeight * 5/7 <=> width * 7/5 (height) <= bandHeight.
    const maxWidthForBand = (bandHeightPx * 5) / 7;
    const cardWidth = Math.floor(
        Math.min(PORTRAIT_HAND_CARD_W_MAX, maxWidthForBand)
    );
    return {
        cardWidth,
        overlap: Math.round(cardWidth * PORTRAIT_HAND_OVERLAP_FRAC),
    };
}
