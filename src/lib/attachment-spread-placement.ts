// Where the attachment spread goes (issue #15124). Pure layout: rects in, rect
// out, so the never-off-screen contract is testable without a layout engine.
//  1. To the RIGHT of the host, always, wrapping into rows and then shrinking
//     the cards rather than leaving the viewport.
//  2. No room there (host on the right edge): above the host, else below it.
//     Raised, when it can be, off the Pass controls.
//  3. With a mouse, one side stays free for the 360px preview dock: the left
//     one, or the right one when the host itself stands where the left dock is.
import { DOCK_EDGE_INSET, DOCK_WIDTH } from "~/lib/card-preview-placement";

export const SPREAD_GAP = 8;
const FULL_W = 104;
const MIN_W = 72;
const CAPTION = 24;
const DOCK_BAND = DOCK_EDGE_INSET + DOCK_WIDTH + SPREAD_GAP;

export type SpreadRect = Pick<
    DOMRect,
    "left" | "right" | "top" | "bottom" | "width" | "height"
>;
type Area = { x0: number; x1: number; y0: number; y1: number };

export type SpreadSpot = {
    left: number;
    top: number;
    /** Card size. */
    w: number;
    h: number;
    perRow: number;
    width: number;
    height: number;
    side: "right" | "above" | "below";
};

type Fit = Omit<SpreadSpot, "left" | "top" | "side">;

/** The widest cards, then the fewest rows, that fit in `area`. */
function fit(
    area: Area,
    count: number,
    fullW: number,
    caption: boolean
): Fit | null {
    const cap = caption ? CAPTION : 0;
    for (let w = fullW; w >= MIN_W; w -= 4) {
        const h = (w * 7) / 5;
        const perRow = Math.min(
            count,
            Math.floor((area.x1 - area.x0 + SPREAD_GAP) / (w + SPREAD_GAP))
        );
        if (perRow < 1) continue;
        const rows = Math.ceil(count / perRow);
        const height = rows * (h + cap + SPREAD_GAP) - SPREAD_GAP;
        if (height > area.y1 - area.y0) continue;
        const width = perRow * (w + SPREAD_GAP) - SPREAD_GAP;
        return { w, h, perRow, width, height };
    }
    return null;
}

const clamp = (v: number, lo: number, hi: number) =>
    Math.max(lo, Math.min(v, hi));

function place(host: SpreadRect, area: Area, count: number, caption: boolean) {
    const fullW = Math.max(host.width, FULL_W);
    const right = { ...area, x0: Math.max(area.x0, host.right + SPREAD_GAP) };
    const above = { ...area, y1: host.top - SPREAD_GAP };
    const below = { ...area, y0: host.bottom + SPREAD_GAP };
    const midY = host.top + host.height / 2;
    const midX = host.left + host.width / 2;
    for (const [side, box] of [
        ["right", right],
        ["above", above],
        ["below", below],
    ] as const) {
        const f = fit(box, count, fullW, caption);
        if (!f) continue;
        return {
            ...f,
            side,
            left:
                side === "right"
                    ? right.x0
                    : clamp(midX - f.width / 2, box.x0, box.x1 - f.width),
            top:
                side === "right"
                    ? clamp(midY - f.height / 2, box.y0, box.y1 - f.height)
                    : side === "above"
                      ? box.y1 - f.height
                      : box.y0,
        } satisfies SpreadSpot;
    }
    return null;
}

/** Raised just enough to leave the Pass controls free, when there is room. */
function liftOff(spot: SpreadSpot, controls: SpreadRect | null): SpreadSpot {
    if (!controls || spot.side === "below") return spot;
    const top = controls.top - SPREAD_GAP - spot.height;
    const covers =
        spot.left < controls.right &&
        spot.left + spot.width > controls.left &&
        spot.top < controls.bottom &&
        spot.top > top;
    return covers && top >= SPREAD_GAP ? { ...spot, top } : spot;
}

/** `host` is the box as SEEN (already turned when tapped), `dock` whether the
 *  hover preview dock can open (a mouse), `controls` the Pass controls. `null`
 *  when `count` cards fit nowhere even at the smallest size. */
export function spreadPlacement(
    host: SpreadRect,
    count: number,
    caption: boolean,
    viewport: { width: number; height: number },
    dock: boolean,
    controls: SpreadRect | null = null
): SpreadSpot | null {
    const all: Area = {
        x0: SPREAD_GAP,
        x1: viewport.width - SPREAD_GAP,
        y0: SPREAD_GAP,
        y1: viewport.height - SPREAD_GAP,
    };
    const clearOfDock =
        host.right + SPREAD_GAP >= DOCK_BAND
            ? { ...all, x0: DOCK_BAND }
            : { ...all, x1: viewport.width - DOCK_BAND };
    const spot =
        (dock ? place(host, clearOfDock, count, caption) : null) ??
        place(host, all, count, caption);
    return spot && liftOff(spot, controls);
}

/** The host's box as SEEN: a tapped card is turned a quarter around its
 *  centre, while its interactive box never turns. */
export function seenHostBox(box: SpreadRect, tapped: boolean): SpreadRect {
    if (!tapped) return box;
    const d = (box.height - box.width) / 2;
    return {
        left: box.left - d,
        right: box.right + d,
        top: box.top + d,
        bottom: box.bottom - d,
        width: box.height,
        height: box.width,
    };
}

/** Whether a point falls in the box around all of `rects`: the way from the
 *  peek to a card of the spread crosses the host or the board beside it. */
export function withinAll(
    point: { x: number; y: number },
    rects: readonly SpreadRect[]
): boolean {
    return (
        rects.length > 0 &&
        point.x >= Math.min(...rects.map((r) => r.left)) &&
        point.x <= Math.max(...rects.map((r) => r.right)) &&
        point.y >= Math.min(...rects.map((r) => r.top)) &&
        point.y <= Math.max(...rects.map((r) => r.bottom))
    );
}
