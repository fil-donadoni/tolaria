import { useEffect, useRef } from "react";

/** A press here keeps a floating preview open: the preview itself, or another
 *  card, whose own click moves it. */
const KEEPS_OPEN = "[data-card-preview-anchored], [data-deck-card]";

/** Closes the preview floating beside a clicked card (issue #15196): Escape,
 *  or a press anywhere else. Escape goes no further, so it does not also close
 *  the surface under the preview. */
export function useDismissFloatingPreview(open: boolean, close: () => void) {
    const latest = useRef(close);
    useEffect(() => {
        latest.current = close;
    });
    useEffect(() => {
        if (!open) return;
        const onDown = (e: PointerEvent) => {
            if (e.target instanceof Element && !e.target.closest(KEEPS_OPEN))
                latest.current();
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            e.stopPropagation();
            latest.current();
        };
        document.addEventListener("pointerdown", onDown);
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("pointerdown", onDown);
            document.removeEventListener("keydown", onKey, true);
        };
    }, [open]);
}
