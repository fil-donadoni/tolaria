import { Separator as SeparatorPrimitive } from "@base-ui/react/separator";

import { cn } from "@/lib/utils";

/**
 * THE divider (PRD #11621 §I, issue #11623): the shadcn (base-ui flavour)
 * separator on the project hairline (`--hairline`), never shadcn's stock
 * `bg-border`. base-ui supplies `role="separator"` and `aria-orientation`.
 * Horizontal by default (a full-width 1px rule); vertical stretches to its
 * row's height. The ornamental divider (`ornamental-divider.tsx`) stays for
 * panel titles — this is the plain rule between content.
 */
function Separator({
    className,
    orientation = "horizontal",
    ...props
}: SeparatorPrimitive.Props) {
    return (
        <SeparatorPrimitive
            data-slot="separator"
            orientation={orientation}
            className={cn(
                "shrink-0 bg-[var(--hairline)] data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:w-px data-[orientation=vertical]:self-stretch",
                className
            )}
            {...props}
        />
    );
}

export { Separator };
