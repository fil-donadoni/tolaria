import { createContext, useContext, useState } from "react";
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip";

import { cn } from "@/lib/utils";
import { useLongPress } from "~/hooks/useLongPress";
import { withSymbols } from "~/lib/oracle-text";
import { tooltipDelay } from "./tooltip-delay";

function TooltipProvider({
    delay = 0,
    ...props
}: TooltipPrimitive.Provider.Props) {
    return (
        <TooltipPrimitive.Provider
            data-slot="tooltip-provider"
            delay={delay}
            {...props}
        />
    );
}

/** Opens the enclosing tooltip: what a touch long press calls. */
const TooltipTouchOpen = createContext<() => void>(() => {});

/** `iconOnly` picks THIS tooltip's open delay (issues #9835, #11626): 0 ms
 *  for a trigger with no visible text, 300 ms otherwise. A trigger's `delay`
 *  alone cannot: under the app's provider (delay 0) base-ui opens every
 *  tooltip of the group instantly, so a per-use delay needs its own provider
 *  — which also takes it out of the instant-reopen group. */
function Tooltip({
    iconOnly = false,
    delay,
    open,
    defaultOpen = false,
    onOpenChange,
    ...props
}: TooltipPrimitive.Root.Props & { iconOnly?: boolean; delay?: number }) {
    const [ownOpen, setOwnOpen] = useState(defaultOpen);
    return (
        <TooltipTouchOpen.Provider value={() => setOwnOpen(true)}>
            <TooltipPrimitive.Provider delay={tooltipDelay(iconOnly, delay)}>
                <TooltipPrimitive.Root
                    data-slot="tooltip"
                    open={open ?? ownOpen}
                    onOpenChange={(next, details) => {
                        setOwnOpen(next);
                        onOpenChange?.(next, details);
                    }}
                    {...props}
                />
            </TooltipPrimitive.Provider>
        </TooltipTouchOpen.Provider>
    );
}

/** Touch has no hover, so a long press opens the tooltip (issue #11632). The
 *  release is swallowed — reading a control's label never activates it — and
 *  the popup stays until a press outside it. A short tap is untouched. */
function TooltipTrigger({
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    ...props
}: TooltipPrimitive.Trigger.Props) {
    const openByTouch = useContext(TooltipTouchOpen);
    const { handlers, dismiss } = useLongPress({ onLongPress: openByTouch });
    return (
        <TooltipPrimitive.Trigger
            data-slot="tooltip-trigger"
            {...props}
            onTouchStart={(e) => {
                onTouchStart?.(e);
                handlers.onTouchStart(e);
            }}
            onTouchMove={(e) => {
                onTouchMove?.(e);
                handlers.onTouchMove(e);
            }}
            onTouchEnd={(e) => {
                onTouchEnd?.(e);
                handlers.onTouchEnd(e);
                // A long hold "locks" the gesture; nothing here dismisses it
                // later, so every release returns the machine to idle.
                dismiss();
            }}
            onTouchCancel={(e) => {
                onTouchCancel?.(e);
                handlers.onTouchCancel();
            }}
        />
    );
}

function TooltipContent({
    className,
    side = "top",
    sideOffset = 4,
    align = "center",
    alignOffset = 0,
    children,
    ...props
}: TooltipPrimitive.Popup.Props &
    Pick<
        TooltipPrimitive.Positioner.Props,
        "align" | "alignOffset" | "side" | "sideOffset"
    >) {
    return (
        <TooltipPrimitive.Portal>
            <TooltipPrimitive.Positioner
                align={align}
                alignOffset={alignOffset}
                side={side}
                sideOffset={sideOffset}
                className="isolate z-modal"
            >
                <TooltipPrimitive.Popup
                    data-slot="tooltip-content"
                    className={cn(
                        "z-modal inline-flex w-fit max-w-xs origin-(--transform-origin) items-center gap-1.5 rounded-md bg-foreground px-3 py-1.5 text-xs text-background has-data-[slot=kbd]:pr-1.5 data-[side=bottom]:slide-in-from-top-2 data-[side=inline-end]:slide-in-from-left-2 data-[side=inline-start]:slide-in-from-right-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 **:data-[slot=kbd]:relative **:data-[slot=kbd]:isolate **:data-[slot=kbd]:z-modal **:data-[slot=kbd]:rounded-sm data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0 data-[state=delayed-open]:zoom-in-95 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
                        className
                    )}
                    {...props}
                >
                    {withSymbols(children)}
                    <TooltipPrimitive.Arrow className="z-modal size-2.5 translate-y-[calc(-50%-2px)] rotate-45 rounded-[2px] bg-foreground fill-foreground data-[side=bottom]:top-1 data-[side=inline-end]:top-1/2! data-[side=inline-end]:-left-1 data-[side=inline-end]:-translate-y-1/2 data-[side=inline-start]:top-1/2! data-[side=inline-start]:-right-1 data-[side=inline-start]:-translate-y-1/2 data-[side=left]:top-1/2! data-[side=left]:-right-1 data-[side=left]:-translate-y-1/2 data-[side=right]:top-1/2! data-[side=right]:-left-1 data-[side=right]:-translate-y-1/2 data-[side=top]:-bottom-2.5" />
                </TooltipPrimitive.Popup>
            </TooltipPrimitive.Positioner>
        </TooltipPrimitive.Portal>
    );
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider };
