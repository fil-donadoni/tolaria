import { useCallback, useEffect, useRef, useState } from "react";
import { createGuardedResizeObserver } from "~/lib/diagnostics/guardedResizeObserver";

export type ScrollEdges = { start: boolean; end: boolean };

/** Which horizontal edges of a scroller still have content beyond them
 *  (issue #3684): drives the edge fade that tells a coarse-pointer user the
 *  row scrolls. Recomputed on scroll and on any size change. */
export function useScrollEdges<T extends HTMLElement>(contentKey?: unknown) {
    const ref = useRef<T>(null);
    const [edges, setEdges] = useState<ScrollEdges>({
        start: false,
        end: false,
    });

    const measure = useCallback(() => {
        const el = ref.current;
        if (!el) return;
        const start = el.scrollLeft > 1;
        const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
        setEdges((prev) =>
            prev.start === start && prev.end === end ? prev : { start, end }
        );
    }, []);

    useEffect(() => {
        measure();
        const el = ref.current;
        if (!el) return;
        const observer = createGuardedResizeObserver("useScrollEdges", measure);
        if (!observer) return;
        observer.observe(el);
        return () => observer.disconnect();
    }, [measure]);

    // Content can grow without the scroller's own box resizing (a count
    // gaining a digit): re-measure when the caller's content key changes.
    useEffect(measure, [measure, contentKey]);

    return { ref, edges, onScroll: measure };
}
