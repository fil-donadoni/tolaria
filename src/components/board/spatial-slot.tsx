import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { Placement } from "~/lib/board-layout";
import { LIFTED_CARD_Z, SLOT_SPRING } from "~/lib/board-motion";
import ArrivalGlow from "./arrival-glow";

type SpatialSlotProps = {
    /** Stable identity for this slot — the card instance id (or a stable
     *  `hidden-*` handle for opponent backs). Drives both the React key and the
     *  cross-zone `layoutId` so the SAME logical element animates when a card
     *  changes zone (#252). */
    slotId: string;
    /** Resolved target placement (already mirrored if needed). */
    placement: Placement;
    /** Base card footprint in px. */
    cardWidth: number;
    cardHeight: number;
    /** Disable this slot's reflow spring so it lands on its placement instantly
     *  (no tween), AND raise it above every sibling slot. Used for the card being
     *  dragged: its own lift cancels the reordered placement, so any slot tween
     *  would show as the card drifting away from the pointer, and its DOM node
     *  stays in place (deferred-commit reorder) so a plain inner z-index can't
     *  lift it over later siblings — the whole slot must be raised. Neighbours
     *  keep springing at their resting stack level. */
    snap?: boolean;
    /** Resting stack level, lifting this slot above sibling slots (a host with
     *  attached satellites sets it so its overhanging peek-stack / badge is not
     *  hidden behind neighbouring cards). Overridden by the drag lift (`snap`). */
    zIndex?: number;
    /** The card in this slot just changed zone — play the one-shot gold arrival
     *  emphasis (no-op for reduced-motion users, see ArrivalGlow). */
    arrivalGlow?: boolean;
    children: ReactNode;
};

/**
 * One animated card slot for the spatial board (PRD #249, slice #252).
 *
 * Two layers, deliberately separated so the placement math stays the single,
 * test-readable source of truth (#251) while the motion is purely visual:
 *
 * - **Outer** (`[data-card-slot]`): carries the *exact* target placement as a
 *   literal `transform` string. Layout tests and target-arrow anchoring read
 *   this, so they always see the resolved position immediately — never a mid-
 *   tween value. A CSS `transition` on `transform` springs the outer element to
 *   its new placement when the card's slot reflows within a zone (add / remove /
 *   reorder) instead of jumping (AC: re-flow doesn't jump).
 * - **Inner** (`motion.div` with `layoutId={slotId}`): a shared-layout element.
 *   When a card changes zone it unmounts from one `SpatialZone` subtree and
 *   mounts in another; motion matches the two by `layoutId` and runs a FLIP so
 *   the SAME perceived element animates across the zone boundary rather than
 *   teleporting (AC: identity preserved across zone change, animates not
 *   destroyed/recreated).
 *
 * Accessibility: when the user prefers reduced motion, both the CSS transition
 * and the motion layout animation are disabled — cards snap to placement.
 *
 * Neither layer is PROMOTED (no `will-change`, issue #11948): Chrome rasters a
 * `will-change` layer once and does not re-raster it when its scale changes, so
 * a shrunk slot stayed soft. The transition still gets a temporary layer.
 */
export default function SpatialSlot({
    slotId,
    placement,
    cardWidth,
    cardHeight,
    snap = false,
    zIndex,
    arrivalGlow = false,
    children,
}: SpatialSlotProps) {
    const reduceMotion = useReducedMotion();

    // A card drawn LARGER than its base box (density tiers, issue #9164) grows
    // the slot's real layout box instead of CSS-scaling it: the image measures
    // the layout box to pick its rendition, so a transform upscale would stretch
    // a base-size bitmap (blur). The centre stays on the placement. Shrinking
    // keeps the transform scale (downscaling a bigger bitmap stays sharp).
    const grow = Math.max(1, placement.scale);
    // Whole pixels: a fractional box is resampled on paint (soft).
    const boxW = grow === 1 ? cardWidth : Math.round(cardWidth * grow);
    const boxH = grow === 1 ? cardHeight : Math.round(cardHeight * grow);
    const transform =
        `translate(${placement.x - boxW / 2}px, ` +
        `${placement.y - boxH / 2}px) ` +
        `rotate(${placement.rotation}deg) scale(${placement.scale / grow})`;

    // A freshly inserted element paints at its initial computed transform with
    // no transition origin, so a permanent `transition: transform` never causes
    // a slide-in from the page origin on mount — it only springs when the
    // transform *changes* (reflow within a zone, or a card landing at a new
    // placement). Disabled entirely for reduced-motion users (accessibility) and
    // for the dragged slot (`snap`): cards snap to placement.
    const animate = !reduceMotion && !snap;

    return (
        <div
            data-card-slot={slotId}
            className="absolute left-0 top-0"
            style={{
                width: boxW,
                height: boxH,
                transform,
                transition: animate
                    ? `transform ${SLOT_SPRING.cssDuration} ${SLOT_SPRING.cssEasing}`
                    : "none",
                // The dragged slot rides above every sibling for the whole
                // gesture (it never reorders in the DOM, so it needs an explicit
                // lift over later-painted slots). Otherwise a host with attached
                // satellites uses its resting `zIndex` so its overhanging
                // peek-stack / badge is not covered by neighbouring cards.
                zIndex: snap ? LIFTED_CARD_Z : zIndex,
            }}
        >
            <motion.div
                layout
                layoutId={slotId}
                transition={
                    reduceMotion || snap ? { duration: 0 } : SLOT_SPRING.motion
                }
                className="relative w-full h-full"
            >
                {children}
                <ArrivalGlow show={arrivalGlow} />
            </motion.div>
        </div>
    );
}
