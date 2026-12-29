import {
    useLayoutEffect,
    useState,
    type ReactNode,
    type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { ANCHORS_REPOSITION_EVENT } from "~/hooks/anchor-reposition";
import { focusNodeSelectors, veilClipPath } from "~/lib/board-focus";
import { visibleRect, type ViewportRect } from "~/lib/visible-rect";

type Point = { x: number; y: number };

type Measured = {
    /** Board-root origin in the viewport. */
    origin: Point;
    holes: ViewportRect[];
    width: number;
    height: number;
};

/** The element whose box is what the player SEES of a lit node: a tapped
 *  permanent's interactive box never turns, its visual layer does. */
function seenElement(el: Element): Element {
    return el.matches("[data-tapped]")
        ? (el.querySelector("[data-tap-visual]") ?? el)
        : el;
}

/** Measure the lit nodes' VISIBLE boxes (a stack row half scrolled out of the
 *  stack panel lights only its visible slice — never a box spilling outside
 *  the panel) and the board root's viewport origin. */
function measure(
    boardRef: RefObject<Element | null>,
    nodes: ReadonlySet<string>
): Measured | null {
    const board = boardRef.current;
    if (!board) return null;
    const root = board.getBoundingClientRect();
    const holes: ViewportRect[] = [];
    for (const node of nodes) {
        for (const sel of focusNodeSelectors(node)) {
            for (const el of Array.from(document.querySelectorAll(sel))) {
                const r = visibleRect(seenElement(el));
                if (r) holes.push(r);
            }
        }
    }
    return {
        origin: { x: root.left, y: root.top },
        holes,
        width: window.innerWidth,
        height: window.innerHeight,
    };
}

/**
 * The board's FOCUS: while a relationship is hovered — a stack row and its
 * targets (issue #9326, variant B), a permanent and what is attached to it —
 * the rest of the board is veiled, darkened AND blurred, so the overlapping
 * cards of a pile do not read as a glitch. The relationship's own elements
 * (`nodes`) are cut out of the veil; `children` is what the relationship draws
 * ABOVE it (its arrows, its attachments).
 *
 * Portaled to `<body>` at `z-modal`: mounted on hover, so it lands later in
 * the document than the stack panel (also `z-modal`) and veils its other rows
 * too, and earlier than a card preview that hover then opens (also
 * `z-modal`), which stays sharp. Context menus and popovers sit at
 * `z-modal-peak`, above both. Pointer-transparent: hover keeps reaching the
 * board beneath.
 */
export default function BoardFocusLayer({
    boardRef,
    nodes,
    veil = true,
    children,
}: {
    /** An element spanning the board root. */
    boardRef: RefObject<Element | null>;
    nodes: ReadonlySet<string>;
    /** `false` draws the children alone: the board is already dimmed by
     *  something else (an open target choice). */
    veil?: boolean;
    children?: (boardOrigin: Point) => ReactNode;
}) {
    const [measured, setMeasured] = useState<Measured | null>(null);
    useLayoutEffect(() => {
        const update = () => setMeasured(measure(boardRef, nodes));
        update();
        window.addEventListener("resize", update);
        document.addEventListener("scroll", update, true);
        window.addEventListener(ANCHORS_REPOSITION_EVENT, update);
        return () => {
            window.removeEventListener("resize", update);
            document.removeEventListener("scroll", update, true);
            window.removeEventListener(ANCHORS_REPOSITION_EVENT, update);
        };
    }, [boardRef, nodes]);

    if (!measured) return null;
    const clip = veilClipPath(measured.holes, measured.width, measured.height);
    return createPortal(
        <>
            {veil && (
                <div
                    aria-hidden
                    data-testid="board-focus-veil"
                    className="pointer-events-none fixed inset-0 z-modal"
                    style={{
                        background: "rgb(0 0 0 / 0.55)",
                        backdropFilter: "blur(5px) saturate(0.7)",
                        WebkitBackdropFilter: "blur(5px) saturate(0.7)",
                        clipPath: `path(nonzero, "${clip}")`,
                    }}
                />
            )}
            {children?.(measured.origin)}
        </>,
        document.body
    );
}
