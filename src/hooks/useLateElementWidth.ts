import { useCallback, useState } from "react";
import { createGuardedResizeObserver } from "~/lib/diagnostics/guardedResizeObserver";

/** The live width of an element that may mount AFTER its component, as
 *  everything inside a dialog does (the portal comes one render later, so the
 *  ref object of `useElementSize` is still empty when its effect runs). Attach
 *  `ref`; `width` is 0 until the element is measured. */
export function useLateElementWidth<T extends HTMLElement>() {
    const [width, setWidth] = useState(0);
    const ref = useCallback((element: T | null) => {
        if (!element) return;
        const measure = () => setWidth(element.clientWidth);
        measure();
        const ro = createGuardedResizeObserver("useLateElementWidth", measure);
        ro?.observe(element);
        return () => ro?.disconnect();
    }, []);
    return { ref, width };
}
