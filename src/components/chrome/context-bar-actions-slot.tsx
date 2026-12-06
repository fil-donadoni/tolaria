import { useContext } from "react";
import { cn } from "~/lib/utils";
import { ContextBarSlotContext } from "./context-bar-slot";

/** The element `ContextBarActions` portals into (issue #11655): inline beside
 *  the overflow on a desktop bar, a column inside the overflow menu when
 *  `folded`. Renders nothing outside a shell. */
export default function ContextBarActionsSlot({ folded }: { folded: boolean }) {
    const slot = useContext(ContextBarSlotContext);
    if (slot === null) return null;
    const { setElement } = slot;
    return (
        <div
            ref={setElement}
            data-slot="context-bar-actions"
            className={cn(
                "empty:hidden",
                folded
                    ? "flex flex-col items-stretch gap-1"
                    : "flex shrink-0 items-center gap-1"
            )}
        />
    );
}
