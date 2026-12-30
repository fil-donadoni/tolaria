import { useEffect } from "react";
import { useArrowHighlight } from "~/hooks/arrowHighlightContext";

/** Lights the permanent an open choice is ABOUT on the board, without hover,
 *  for as long as the prompt is mounted: the choice answered, or the next
 *  trigger's prompt, replaces or clears it. No-op outside the board's arrow
 *  provider and for a choice that names no permanent. */
export function usePendingChoiceHighlight(
    subjectInstanceId: string | undefined
): void {
    const setGroup = useArrowHighlight()?.setGroup;
    useEffect(() => {
        if (!setGroup || subjectInstanceId === undefined) return;
        const lit: ReadonlySet<string> = new Set([subjectInstanceId]);
        setGroup(lit);
        // Clear only our own set: a spread opened since owns the group now.
        return () => setGroup((now) => (now === lit ? null : now));
    }, [setGroup, subjectInstanceId]);
}
