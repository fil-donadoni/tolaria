import { Children, isValidElement, type ReactNode } from "react";

/** Whether a trigger element draws text a sighted user reads: a string child
 *  anywhere in its tree, skipping `aria-hidden` subtrees (icons). */
export function hasVisibleText(node: ReactNode): boolean {
    return Children.toArray(node).some((child) => {
        if (typeof child === "string") return child.trim() !== "";
        if (typeof child === "number") return true;
        if (
            !isValidElement<{ children?: ReactNode; "aria-hidden"?: unknown }>(
                child
            )
        )
            return false;
        if (child.props["aria-hidden"]) return false;
        return hasVisibleText(child.props.children);
    });
}
