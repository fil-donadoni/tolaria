// DOM reads for the hover preview dock side (issues #8955, #9500, #10463) — kept
// out of `card-preview-placement.ts`, whose decision stays pure.
import type { DockAnchor } from "~/lib/card-preview-placement";

/** The hovered card's element as a {@link chooseDockSide} anchor: its live
 *  rect (issue #10463), and whether it is a land on the battlefield. */
export function dockAnchorOf(el: Element, isLandCard = false): DockAnchor {
    return {
        rect: el.getBoundingClientRect(),
        landInPlay:
            isLandCard && el.closest("[data-arrow-anchor-permanent]") !== null,
    };
}

/** The on-screen rects of the board nodes a hover highlight lit (issue
 *  #9500): permanents, players, stack items — by their arrow anchors —
 *  except the hovered card itself. */
export function litNodeRects(
    nodes: Iterable<string> | null | undefined,
    exceptEl?: Element | null
): DOMRect[] {
    if (!nodes) return [];
    const rects: DOMRect[] = [];
    for (const id of nodes) {
        const sel = ["permanent", "player", "stack"]
            .map((k) => `[data-arrow-anchor-${k}="${CSS.escape(id)}"]`)
            .join(",");
        for (const el of document.querySelectorAll(sel)) {
            // The hovered card itself (its anchor wraps it, or it wraps it).
            if (exceptEl && (el.contains(exceptEl) || exceptEl.contains(el)))
                continue;
            rects.push(el.getBoundingClientRect());
        }
    }
    return rects;
}

/** The rect of the floating group `card` sits in, when it declares itself with
 *  `data-preview-keep-clear` (the attachment spread, issue #15124): hovering
 *  one card of the group must not cover the others. */
export function keepClearRects(card: Element): DOMRect[] {
    const group = card.closest("[data-preview-keep-clear]");
    return group ? [group.getBoundingClientRect()] : [];
}
