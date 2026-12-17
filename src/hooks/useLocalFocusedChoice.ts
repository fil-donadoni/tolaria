import { useCallback, useContext, useEffect, useState } from "react";
import { usePromptCollapseHotkey } from "~/hooks/usePromptCollapseHotkey";
import { MinimizedChoiceContext } from "~/hooks/useMinimizedChoice";

/** The collapsed flag of one Focused Choice that is not a Pending Choice (a
 *  cast-flow picker, a confirm; PRD issue #11621 § B, issue #11651). While
 *  collapsed it registers its way back with the board's controller pod; `C`
 *  toggles it, like a Pending Choice's. Outside a board the flag still works. */
export function useLocalFocusedChoice(
    label: string,
    /** False while the surface is not shown: it opens expanded next time and
     *  `C` is not taken. */
    active = true
): {
    collapsed: boolean;
    collapse: () => void;
    /** Opens it again — for a screen with no controller to carry the way back. */
    restore: () => void;
} {
    const setLocalCollapse = useContext(
        MinimizedChoiceContext
    )?.setLocalCollapse;
    const [collapsed, setCollapsed] = useState(false);
    if (!active && collapsed) setCollapsed(false);

    useEffect(() => {
        if (!collapsed || !setLocalCollapse) return;
        setLocalCollapse({ label, restore: () => setCollapsed(false) });
        return () => setLocalCollapse(null);
    }, [collapsed, label, setLocalCollapse]);

    const collapse = useCallback(() => setCollapsed(true), []);
    usePromptCollapseHotkey(
        useCallback(() => {
            if (active) setCollapsed((c) => !c);
        }, [active])
    );
    const restore = useCallback(() => setCollapsed(false), []);
    return { collapsed, collapse, restore };
}
