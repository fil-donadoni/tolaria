import { useMemo, useState, type ReactNode } from "react";
import { ContextBarSlotContext, type ContextBarSlot } from "./context-bar-slot";

/** Owns the contextual bar's action-slot element for one `AppShell`. */
export default function ContextBarSlotProvider({
    children,
}: {
    children: ReactNode;
}) {
    const [element, setElement] = useState<HTMLElement | null>(null);
    const value = useMemo<ContextBarSlot>(
        () => ({ element, setElement }),
        [element]
    );
    return (
        <ContextBarSlotContext.Provider value={value}>
            {children}
        </ContextBarSlotContext.Provider>
    );
}
