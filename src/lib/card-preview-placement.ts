// Placement of the beside-the-card anchored Card Preview (issue #5664). Pure
// layout, no DOM access: the caller passes the anchor's rect, the panel's
// measured size and the viewport size, so the full-visibility contract is
// testable without a layout engine.

export const ANCHORED_PREVIEW_GAP = 8;
export const ANCHORED_PREVIEW_VIEWPORT_PAD = 8;

export type AnchorRect = Pick<DOMRect, "top" | "left" | "right" | "height">;

export type Viewport = { width: number; height: number };

/** Clamp the preview so it sits next to the anchored card without ever
 *  overflowing the viewport. Prefers the right side, falls back to the left,
 *  and otherwise picks whichever side has more room. */
export function clampAnchoredPreviewPosition(
    cardRect: AnchorRect,
    width: number,
    height: number,
    viewport: Viewport
): { top: number; left: number } {
    const pad = ANCHORED_PREVIEW_VIEWPORT_PAD;
    const gap = ANCHORED_PREVIEW_GAP;
    const { width: vw, height: vh } = viewport;

    let left: number;
    const fitsRight = cardRect.right + gap + width <= vw - pad;
    const fitsLeft = cardRect.left - gap - width >= pad;
    if (fitsRight) {
        left = cardRect.right + gap;
    } else if (fitsLeft) {
        left = cardRect.left - gap - width;
    } else {
        const gapRight = vw - cardRect.right;
        const gapLeft = cardRect.left;
        left =
            gapRight >= gapLeft
                ? cardRect.right + gap
                : cardRect.left - gap - width;
    }
    left = Math.max(pad, Math.min(left, vw - pad - width));

    // Bottom clamp first, top clamp last: a panel taller than the viewport
    // pins to the top pad and its `maxHeight` cap keeps the bottom on screen.
    const cardCenterY = cardRect.top + cardRect.height / 2;
    const maxTop = vh - pad - height;
    const top = Math.max(pad, Math.min(cardCenterY - height / 2, maxTop));

    return { top, left };
}

// Hover preview dock side (issues #8955, #9500, #10463). The dock is a fixed
// panel on a viewport edge, and its side is measured live at dwell time:
//  1. It never covers the hovered card when the other side is clear of it: a
//     covered card cannot be clicked, so nothing else outranks this. While a
//     target is chosen every legal target is lit, usually on both sides.
//  2. A land in play docks it RIGHT: lands sit flush left.
//  3. Otherwise LEFT, moving right only when the left rect would overlap a lit
//     card (the planeswalker an attacker attacks) and the right one would not.
// Horizontal test only: the band's vertical extent depends on a CSS variable
// (`--preview-bottom-safe`) that pure layout code cannot read.

export const DOCK_WIDTH = 360;
/** Gap between the dock and the viewport edge it is docked to. */
export const DOCK_EDGE_INSET = 8;

export type DockSide = "right" | "left";

/** Panel width for `faces` printed/text faces: one single-card width each
 *  (issue #13746). */
export function dockWidth(faces: number): number {
    return DOCK_WIDTH * Math.max(1, faces);
}

export type PreviewFaceShape = {
    /** A second identity is shown (copy permanent, face-down, full text). */
    hasOriginal: boolean;
    /** The presented card is double-faced with a printed back (CR 712). */
    hasBack: boolean;
    /** The presented face has a printed image. */
    hasPrint: boolean;
};

/** How many single-card widths the preview panel needs in `mode`. Printed card
 *  shows every printed face (a DFC front + back, a copy's Original); Live text
 *  keeps a DFC in one column and only a second identity adds a face. */
export function previewFaceCount(
    mode: string,
    { hasOriginal, hasBack, hasPrint }: PreviewFaceShape
): number {
    const second = hasOriginal ? 1 : 0;
    if (mode === "printed" && hasPrint) return 1 + (hasBack ? 1 : 0) + second;
    return 1 + second;
}

type Span = Pick<DOMRect, "left" | "right">;

/** The hovered card, as far as the dock cares. */
export type DockAnchor = {
    rect: Span;
    /** A land on the battlefield (rule 2 of the block comment). */
    landInPlay?: boolean;
};

function intersects(r: Span, band: Span): boolean {
    return r.right > band.left && r.left < band.right;
}

/** Side to dock on, decided when the dock opens (see the block comment). */
export function chooseDockSide(
    anchor: DockAnchor,
    width: number,
    viewport: Viewport,
    keepClear: ReadonlyArray<Span> = []
): DockSide {
    const leftBand = { left: 0, right: DOCK_EDGE_INSET + width };
    const rightBand = {
        left: viewport.width - DOCK_EDGE_INSET - width,
        right: viewport.width,
    };
    const coversLeft = intersects(anchor.rect, leftBand);
    const coversRight = intersects(anchor.rect, rightBand);
    if (coversLeft !== coversRight) return coversLeft ? "right" : "left";
    if (coversLeft) {
        // Both sides reach the card (wide dock, narrow viewport): the far one
        // covers less of it.
        const center = (anchor.rect.left + anchor.rect.right) / 2;
        return center < viewport.width / 2 ? "right" : "left";
    }
    if (anchor.landInPlay) return "right";
    const litLeft = keepClear.some((r) => intersects(r, leftBand));
    const litRight = keepClear.some((r) => intersects(r, rightBand));
    return litLeft && !litRight ? "right" : "left";
}
