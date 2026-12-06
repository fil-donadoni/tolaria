import { useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ContextBarSlotContext } from "./context-bar-slot";

/**
 * Render `children` in the shell's contextual bar (issue #11655).
 *
 * Inside `AppShell` the children are portaled into the bar's action slot (on a
 * phone that slot lives in the bar's overflow menu — see `AppContextBar`);
 * until the bar has mounted its slot nothing renders. Outside a shell the
 * children render inline, so a surface mounted bare keeps every control
 * reachable.
 */
export default function ContextBarActions({
    children,
}: {
    children: ReactNode;
}) {
    const slot = useContext(ContextBarSlotContext);
    if (slot === null) return <>{children}</>;
    if (slot.element === null) return null;
    return createPortal(children, slot.element);
}
