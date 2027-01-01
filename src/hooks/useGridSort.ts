import { useEffect, useRef, useState } from "react";
import { SLOT_SPRING } from "~/lib/board-motion";
import { moveItem } from "~/lib/board-layout";

/** Travel before a press is a drag: a finger jitters more than a mouse. */
const START_PX = { touch: 10, other: 6 } as const;
/** `SLOT_SPRING.cssDuration`, in ms. */
const SETTLE_MS = 340;

type Point = { x: number; y: number };
type Drag = {
    id: string;
    from: number;
    to: number;
    /** How far the card is from its own place. */
    by: Point;
    /** Each place's centre, in the order the cards had at the press. */
    slots: Point[];
    /** Released: gliding to its new place, not yet reordered. */
    settling: boolean;
};

const nearest = (slots: Point[], p: Point) =>
    slots.reduce(
        (best, s, i) =>
            Math.hypot(s.x - p.x, s.y - p.y) <
            Math.hypot(slots[best].x - p.x, slots[best].y - p.y)
                ? i
                : best,
        0
    );

/** Drag to sort cards laid out on wrapping rows (issue #15260). As in the
 *  board's hand, the order changes once, on release: until then the cards only
 *  slide, so the dragged node keeps its pointer capture. */
export function useGridSort(
    order: string[],
    onSort: ((order: string[]) => void) | undefined
) {
    const [drag, setDrag] = useState<Drag | null>(null);
    const nodes = useRef(new Map<string, HTMLElement>());
    const press = useRef<{ x: number; y: number; slots: Point[] } | null>(null);
    const swallowClick = useRef(false);

    useEffect(() => {
        if (!drag?.settling) return;
        const timer = setTimeout(() => {
            if (drag.from !== drag.to)
                onSort?.(moveItem(order, drag.from, drag.to));
            setDrag(null);
        }, SETTLE_MS);
        return () => clearTimeout(timer);
    }, [drag, order, onSort]);

    const release = () => {
        press.current = null;
        if (!drag || drag.settling) return;
        swallowClick.current = true;
        const home = drag.slots[drag.from];
        const goal = drag.slots[drag.to];
        setDrag({
            ...drag,
            settling: true,
            by: { x: goal.x - home.x, y: goal.y - home.y },
        });
    };

    const cardProps = (id: string, index: number) => {
        const isDragged = drag?.id === id;
        let by: Point = { x: 0, y: 0 };
        if (drag && isDragged) by = drag.by;
        else if (drag) {
            // The cards between the old place and the new one move over by one.
            const { from, to, slots } = drag;
            const at =
                index > from && index <= to
                    ? index - 1
                    : index < from && index >= to
                      ? index + 1
                      : index;
            by = {
                x: slots[at].x - slots[index].x,
                y: slots[at].y - slots[index].y,
            };
        }
        return {
            ref: (node: HTMLElement | null) => {
                if (node) nodes.current.set(id, node);
                else nodes.current.delete(id);
            },
            style: {
                transform: drag
                    ? `translate(${by.x}px, ${by.y}px)${isDragged && !drag.settling ? " scale(1.05)" : ""}`
                    : undefined,
                transition:
                    drag && (!isDragged || drag.settling)
                        ? `transform ${SLOT_SPRING.cssDuration} ${SLOT_SPRING.cssEasing}`
                        : undefined,
                zIndex: isDragged ? 10 : undefined,
            },
            onDragStart: (e: React.DragEvent) => e.preventDefault(),
            onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
                swallowClick.current = false;
                if (!onSort || e.button !== 0 || drag) return;
                press.current = {
                    x: e.clientX,
                    y: e.clientY,
                    slots: order.map((each) => {
                        const r = nodes.current
                            .get(each)!
                            .getBoundingClientRect();
                        return {
                            x: r.left + r.width / 2,
                            y: r.top + r.height / 2,
                        };
                    }),
                };
            },
            onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
                const p = press.current;
                if (!p) return;
                const moved = { x: e.clientX - p.x, y: e.clientY - p.y };
                if (!drag) {
                    const start =
                        e.pointerType === "touch"
                            ? START_PX.touch
                            : START_PX.other;
                    if (Math.hypot(moved.x, moved.y) < start) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                }
                const home = p.slots[index];
                setDrag({
                    id,
                    from: index,
                    to: nearest(p.slots, {
                        x: home.x + moved.x,
                        y: home.y + moved.y,
                    }),
                    by: moved,
                    slots: p.slots,
                    settling: false,
                });
            },
            onPointerUp: release,
            onPointerCancel: release,
            onLostPointerCapture: (e: React.PointerEvent<HTMLElement>) => {
                // A touch's implicit capture leaving a child bubbles here too.
                if (e.target === e.currentTarget) release();
            },
            onClickCapture: (e: React.MouseEvent) => {
                if (!swallowClick.current) return;
                swallowClick.current = false;
                e.stopPropagation();
                e.preventDefault();
            },
        };
    };

    return { cardProps, dragging: drag !== null };
}
