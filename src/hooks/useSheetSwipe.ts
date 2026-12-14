import { useCallback, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";

/** Pointer travel (px) before a press on the grip is a drag, not a tap. */
const DRAG_START_PX = 6;
/** Downward travel (px) past which releasing the grip closes the sheet;
 *  releasing short of it springs the sheet back to rest. */
export const SHEET_DISMISS_PX = 80;

type Press = {
    pointerId: number;
    startY: number;
    active: boolean;
    /** Live downward offset, written synchronously in the move handler: the
     *  authoritative value `commit` reads. `offset` state only drives the
     *  transform and must never decide the dismissal — a fast flick fires the
     *  discrete `pointerup` before React has rendered the last
     *  continuous-priority move, so a `commit` closed over the state reads a
     *  stale offset and springs back instead of closing. */
    dy: number;
};

/**
 * The ONE swipe-to-dismiss gesture of the shared sheet's bottom mode (PRD
 * #11621 §I, issue #11633): dragging the grip down past
 * {@link SHEET_DISMISS_PX} closes the sheet, releasing short of it springs
 * back. Pointer events, so touch and mouse behave the same.
 *
 * Returns the handlers for the grip and the style for the sheet. `style` is
 * `undefined` at rest so the sheet's own enter/exit transition stays in
 * charge; while a finger is down the transition is off, on release the
 * transform eases back.
 */
export function useSheetSwipe(onDismiss: () => void) {
    const [offset, setOffset] = useState(0);
    const [dragging, setDragging] = useState(false);
    const press = useRef<Press | null>(null);

    const commit = useCallback(() => {
        const p = press.current;
        press.current = null;
        setDragging(false);
        if (p?.active && p.dy > SHEET_DISMISS_PX) {
            onDismiss();
        } else {
            setOffset(0);
        }
    }, [onDismiss]);

    const onPointerDown = useCallback((e: ReactPointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        press.current = {
            pointerId: e.pointerId,
            startY: e.clientY,
            active: false,
            dy: 0,
        };
    }, []);

    const onPointerMove = useCallback((e: ReactPointerEvent<HTMLElement>) => {
        const p = press.current;
        if (!p) return;
        const dy = e.clientY - p.startY;
        if (!p.active) {
            if (Math.abs(dy) < DRAG_START_PX) return;
            p.active = true;
            setDragging(true);
            e.currentTarget.setPointerCapture(p.pointerId);
        }
        // Downward only: the grip is a CLOSE gesture, never a lift.
        const clamped = Math.max(0, dy);
        p.dy = clamped;
        setOffset(clamped);
    }, []);

    const onPointerUp = useCallback(
        (e: ReactPointerEvent<HTMLElement>) => {
            if (
                press.current &&
                e.currentTarget.hasPointerCapture(press.current.pointerId)
            ) {
                e.currentTarget.releasePointerCapture(press.current.pointerId);
            }
            commit();
        },
        [commit]
    );

    const onPointerCancel = useCallback(() => {
        press.current = null;
        setDragging(false);
        setOffset(0);
    }, []);

    const onLostPointerCapture = useCallback(
        (e: ReactPointerEvent<HTMLElement>) => {
            // Touch-only trap: a touch pointerdown gives the pressed CHILD
            // implicit capture, so the first `setPointerCapture` on the grip
            // transfers it away and fires `lostpointercapture` on the child,
            // bubbling here. Committing on that would end the drag on its first
            // move. Only the grip itself losing capture may commit.
            if (e.target !== e.currentTarget) return;
            if (press.current) commit();
        },
        [commit]
    );

    const style: CSSProperties | undefined =
        offset > 0 || dragging
            ? {
                  transform: `translateY(${offset}px)`,
                  transition: dragging ? "none" : undefined,
              }
            : undefined;

    return {
        gripProps: {
            onPointerDown,
            onPointerMove,
            onPointerUp,
            onPointerCancel,
            onLostPointerCapture,
        },
        style,
    };
}
