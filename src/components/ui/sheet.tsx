"use client";

import * as React from "react";
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { cn } from "@/lib/utils";

import { CloseButton } from "@/components/ui/close-button";
import { useSheetSwipe } from "@/hooks/useSheetSwipe";

/**
 * The open sheet's own close, for the swipe (issue #12663). It goes through
 * the dialog root's imperative `close` (`actionsRef`), which runs the same
 * `onOpenChange(false)` a close button does, so a controlled and an
 * uncontrolled sheet both end the same way — without the visually-hidden
 * close button the swipe used to click, a zero-size control on every open
 * bottom sheet (`check:ui`'s `ctrlsZero` Floor).
 */
const SheetDismissContext = React.createContext<() => void>(() => {});

/**
 * THE sheet (PRD #11621 §I, issue #11633): one component, two modes —
 *
 *   side   — `left` / `right` / `top`: an edge panel (the debug sheet), no
 *            grip, closed by its close button, Escape or an outside press;
 *   bottom — `side="bottom"`: the phone sheet. A grip you drag down to
 *            dismiss ({@link useSheetSwipe}, the ONE swipe gesture), the shared
 *            scrim, a hairline top edge, the safe-area inset, and a height cap
 *            of the viewport less `2rem` (`dvh`) with the BODY scrolling, so a
 *            pinned `footer` never leaves the screen.
 *
 * Replaces the three bespoke copies (`BottomSheet`, `ActionSheet`'s shell, the
 * controller phase sheet) that each had their own scrim, cap and swipe.
 * Portaled and unmounted when closed (base-ui dialog); Escape and the
 * dialog-over-dialog case are the dialog's own.
 */
function Sheet({ actionsRef, ...props }: SheetPrimitive.Root.Props) {
    const ownActions = React.useRef<SheetPrimitive.Root.Actions | null>(null);
    const actions = actionsRef ?? ownActions;
    const dismiss = React.useCallback(
        () => actions.current?.close(),
        [actions]
    );
    return (
        <SheetDismissContext.Provider value={dismiss}>
            <SheetPrimitive.Root
                data-slot="sheet"
                actionsRef={actions}
                {...props}
            />
        </SheetDismissContext.Provider>
    );
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
    return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
    return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
    return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({
    className,
    scrim = false,
    ...props
}: SheetPrimitive.Backdrop.Props & {
    /** The shared full-screen scrim (`.modal-scrim`: colour plus the heavy
     *  backdrop blur every modal overlay uses) instead of the light side
     *  wash. Replaces the wash classes outright: a utility merged over the
     *  scrim's own rule could win the cascade and blank it. */
    scrim?: boolean;
}) {
    return (
        <SheetPrimitive.Backdrop
            data-slot="sheet-overlay"
            // base-ui drops the backdrop of a dialog nested in another; the
            // bottom sheet keeps its own, or what is behind it stays live.
            forceRender={scrim}
            className={cn(
                scrim
                    ? "fixed inset-0 z-modal modal-scrim transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0"
                    : "fixed inset-0 z-50 bg-black/10 transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0 supports-backdrop-filter:backdrop-blur-xs",
                className
            )}
            {...props}
        />
    );
}

function SheetContent({
    className,
    children,
    side = "right",
    showCloseButton = side !== "bottom",
    showOverlay = true,
    title,
    footer,
    style,
    ...props
}: SheetPrimitive.Popup.Props & {
    side?: "top" | "right" | "bottom" | "left";
    showCloseButton?: boolean;
    /**
     * Whether to paint the backdrop. `false` is for a NON-MODAL sheet
     * (`<Sheet modal={false}>`): base-ui's `Backdrop` is a `fixed inset-0`
     * element with no `pointer-events: none` of its own, so a non-modal sheet
     * that still rendered one would swallow every click on the page behind it
     * — which is the whole thing "non-modal" promises not to do. Dismissal is
     * unaffected: `useDismiss` binds outside-press and `Escape` on the
     * document, not on the backdrop.
     */
    showOverlay?: boolean;
    /** Bottom mode: the title row text and the dialog's accessible name. */
    title?: string;
    /** Bottom mode: a pinned footer (a CTA row). A flex sibling of the
     *  scrolling body, never `position: sticky` (the shell's sticky census,
     *  issue #2274, is a registry of elements pinned to a scroller). */
    footer?: React.ReactNode;
}) {
    const bottom = side === "bottom";
    const swipe = useSheetSwipe(React.useContext(SheetDismissContext));
    return (
        <SheetPortal>
            {showOverlay && <SheetOverlay scrim={bottom} />}
            <SheetPrimitive.Popup
                data-slot="sheet-content"
                data-side={side}
                {...(title ? { "aria-label": title } : {})}
                className={cn(
                    "fixed flex flex-col gap-4 bg-popover bg-clip-padding text-sm text-popover-foreground shadow-lg transition duration-200 ease-in-out data-ending-style:opacity-0 data-starting-style:opacity-0 data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:h-auto data-[side=bottom]:border-t data-[side=bottom]:data-ending-style:translate-y-[2.5rem] data-[side=bottom]:data-starting-style:translate-y-[2.5rem] data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:h-full data-[side=left]:w-3/4 data-[side=left]:border-r data-[side=left]:data-ending-style:translate-x-[-2.5rem] data-[side=left]:data-starting-style:translate-x-[-2.5rem] data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:h-full data-[side=right]:w-3/4 data-[side=right]:border-l data-[side=right]:data-ending-style:translate-x-[2.5rem] data-[side=right]:data-starting-style:translate-x-[2.5rem] data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:h-auto data-[side=top]:border-b data-[side=top]:data-ending-style:translate-y-[-2.5rem] data-[side=top]:data-starting-style:translate-y-[-2.5rem] data-[side=left]:sm:max-w-sm data-[side=right]:sm:max-w-sm",
                    // `z-modal`, not merged over `z-50`: tailwind-merge does not
                    // know the layer name, and the utilities-layer `z-50` would
                    // beat the components-layer `.z-modal`, burying the panel
                    // under its own scrim.
                    bottom ? "z-modal" : "z-50",
                    bottom &&
                        "max-h-[calc(100dvh-2rem)] gap-0 rounded-t-2xl border-[var(--hairline)] bg-surface pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-2xl",
                    className
                )}
                style={bottom ? { ...swipe.style, ...style } : style}
                {...props}
            >
                {bottom ? (
                    <>
                        {/* The grip: the visible pill inside a 48px hit area
                            (ADR 0009's touch-target convention) — the one
                            drag-to-dismiss handle every bottom sheet shares. */}
                        <div
                            data-slot="sheet-grip"
                            role="presentation"
                            aria-hidden="true"
                            className="flex h-12 w-full shrink-0 touch-none items-center justify-center select-none"
                            {...swipe.gripProps}
                        >
                            <div className="h-1 w-10 rounded-full bg-[var(--hairline-strong)]" />
                        </div>
                        {title && (
                            <div className="flex shrink-0 items-center justify-between px-3">
                                <SheetTitle className="text-display text-sm text-parchment">
                                    {title}
                                </SheetTitle>
                                <SheetPrimitive.Close
                                    render={
                                        <CloseButton
                                            aria-label={`Close ${title.toLowerCase()}`}
                                        />
                                    }
                                />
                            </div>
                        )}
                        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                            {children}
                        </div>
                        {footer && <div className="shrink-0">{footer}</div>}
                    </>
                ) : (
                    children
                )}
                {showCloseButton && (
                    <SheetPrimitive.Close
                        data-slot="sheet-close"
                        render={
                            <CloseButton className="absolute top-3 right-3" />
                        }
                    />
                )}
            </SheetPrimitive.Popup>
        </SheetPortal>
    );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sheet-header"
            className={cn("flex flex-col gap-0.5 p-4", className)}
            {...props}
        />
    );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="sheet-footer"
            className={cn("mt-auto flex flex-col gap-2 p-4", className)}
            {...props}
        />
    );
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
    return (
        <SheetPrimitive.Title
            data-slot="sheet-title"
            className={cn("text-base font-medium text-foreground", className)}
            {...props}
        />
    );
}

function SheetDescription({
    className,
    ...props
}: SheetPrimitive.Description.Props) {
    return (
        <SheetPrimitive.Description
            data-slot="sheet-description"
            className={cn("text-sm text-muted-foreground", className)}
            {...props}
        />
    );
}

export {
    Sheet,
    SheetTrigger,
    SheetClose,
    SheetContent,
    SheetHeader,
    SheetFooter,
    SheetTitle,
    SheetDescription,
};
