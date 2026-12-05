import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";

import { cn } from "@/lib/utils";

/**
 * THE tabs (PRD #11621 §I, issue #11623; owner ruling H on issue #11664):
 * for REAL tabs — sibling views of one page, one shown at a time. A pill
 * choice that filters or switches a mode in place is the segmented control
 * (`segmented-control.tsx`), not this.
 *
 * base-ui owns the behaviour: `role="tablist"` / `tab` / `tabpanel` wired by
 * id, one tab stop, ArrowLeft / ArrowRight (Up / Down when vertical), Home /
 * End move between tabs and activate them (`TabsList` below), disabled tabs
 * skipped, the inactive panels unmounted.
 * The look is the gallery's form in today's colours: a row of labels on a
 * hairline, the active one in parchment over an ivory underline, the rest
 * muted. Focus and disabled are the shared recipes (issue #11625).
 */
function Tabs({ className, ...props }: TabsPrimitive.Root.Props) {
    return (
        <TabsPrimitive.Root
            data-slot="tabs"
            className={cn(
                "flex flex-col gap-3 data-[orientation=vertical]:flex-row",
                className
            )}
            {...props}
        />
    );
}

/** `activateOnFocus` defaults ON (WAI-ARIA APG "automatic activation"): the
 *  panels are local and instant, so an arrow key both moves and shows — the
 *  same contract as the segmented control. A list whose panels are costly
 *  passes `activateOnFocus={false}` (move with arrows, Enter / Space show). */
function TabsList({
    className,
    activateOnFocus = true,
    ...props
}: TabsPrimitive.List.Props) {
    return (
        <TabsPrimitive.List
            data-slot="tabs-list"
            activateOnFocus={activateOnFocus}
            className={cn(
                "flex items-end gap-5 border-b border-[var(--hairline)] data-[orientation=vertical]:flex-col data-[orientation=vertical]:items-stretch data-[orientation=vertical]:gap-1 data-[orientation=vertical]:border-b-0 data-[orientation=vertical]:border-r",
                className
            )}
            {...props}
        />
    );
}

function TabsTrigger({ className, ...props }: TabsPrimitive.Tab.Props) {
    return (
        <TabsPrimitive.Tab
            data-slot="tabs-trigger"
            className={cn(
                "-mb-px inline-flex min-h-[var(--control-h-sm)] items-center gap-1.5 border-b-2 border-transparent pb-2 text-sm font-semibold whitespace-nowrap text-text-muted transition-colors outline-none hover:text-parchment data-active:border-accent data-active:text-parchment data-disabled:cursor-not-allowed data-disabled:text-text-disabled data-disabled:hover:text-text-disabled data-[orientation=vertical]:mr-[-1px] data-[orientation=vertical]:mb-0 data-[orientation=vertical]:border-b-0 data-[orientation=vertical]:border-r-2 data-[orientation=vertical]:pr-3 data-[orientation=vertical]:pb-0 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        />
    );
}

function TabsContent({ className, ...props }: TabsPrimitive.Panel.Props) {
    return (
        <TabsPrimitive.Panel
            data-slot="tabs-content"
            className={cn("flex-1 text-sm outline-none", className)}
            {...props}
        />
    );
}

export { Tabs, TabsList, TabsTrigger, TabsContent };
