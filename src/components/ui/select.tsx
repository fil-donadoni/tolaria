import * as React from "react";
import { Select as SelectPrimitive } from "@base-ui/react/select";
import { CheckIcon, ChevronDownIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { withSymbols } from "~/lib/oracle-text";
import {
    MENU_INDICATOR_ITEM_CLASS,
    MENU_INDICATOR_SLOT_CLASS,
    MENU_LABEL_CLASS,
    MENU_POPUP_CLASS,
    MENU_SEPARATOR_CLASS,
} from "@/components/ui/menu-recipes";
import { Separator } from "@/components/ui/separator";

/**
 * THE select (PRD #11621 §I, issue #11623; owner ruling H on issue #11664):
 * a FIELD — left-aligned value, the input's height, edge and dark ground, a
 * chevron on the right — that opens the app's ONE menu row
 * (`menu-recipes.ts`, ruling J). The chosen option carries the check mark on
 * the right, the only place a check ever sits in a menu. Never the browser's
 * native `<select>`.
 *
 * base-ui owns the behaviour: Enter / Space / ArrowDown open the list on the
 * selected option, arrows move, typing jumps to a label, Enter picks, Escape
 * and an outside press close, focus returns to the trigger, and a hidden
 * input carries the value into a `<form>`. The list drops below the field
 * like a menu (`alignItemWithTrigger={false}`), at least as wide as it.
 */
function Select<Value, Multiple extends boolean | undefined = false>(
    props: SelectPrimitive.Root.Props<Value, Multiple>
) {
    return <SelectPrimitive.Root {...props} />;
}

function SelectGroup({ ...props }: SelectPrimitive.Group.Props) {
    return <SelectPrimitive.Group data-slot="select-group" {...props} />;
}

function SelectValue({ className, ...props }: SelectPrimitive.Value.Props) {
    return (
        <SelectPrimitive.Value
            data-slot="select-value"
            className={cn(
                "min-w-0 flex-1 truncate text-left data-placeholder:text-text-disabled",
                className
            )}
            {...props}
        />
    );
}

function SelectTrigger({
    className,
    children,
    ...props
}: SelectPrimitive.Trigger.Props) {
    return (
        <SelectPrimitive.Trigger
            data-slot="select-trigger"
            className={cn(
                // The input's field (`input.tsx`): `--control-h`, the
                // control edge, the recessed ground; focus and disabled are
                // the shared recipes (issue #11625).
                "flex h-[var(--control-h)] w-full min-w-0 items-center justify-between gap-2 rounded-sm border border-border-strong bg-surface-base px-2.5 py-1 text-left text-sm whitespace-nowrap text-text transition-colors outline-none select-none control-disabled aria-invalid:border-danger [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
                className
            )}
            {...props}
        >
            {children}
            <SelectPrimitive.Icon
                render={
                    <ChevronDownIcon className="text-text-muted transition-transform in-data-popup-open:rotate-180" />
                }
            />
        </SelectPrimitive.Trigger>
    );
}

function SelectContent({
    className,
    children,
    side = "bottom",
    sideOffset = 4,
    align = "start",
    alignOffset = 0,
    ...props
}: SelectPrimitive.Popup.Props &
    Pick<
        SelectPrimitive.Positioner.Props,
        "align" | "alignOffset" | "side" | "sideOffset"
    >) {
    return (
        <SelectPrimitive.Portal>
            <SelectPrimitive.Positioner
                className="isolate z-modal-peak outline-none"
                side={side}
                sideOffset={sideOffset}
                align={align}
                alignOffset={alignOffset}
                alignItemWithTrigger={false}
            >
                <SelectPrimitive.Popup
                    data-slot="select-content"
                    className={cn(
                        "z-modal-peak min-w-(--anchor-width)",
                        MENU_POPUP_CLASS,
                        className
                    )}
                    {...props}
                >
                    <SelectPrimitive.List className="flex flex-col gap-[var(--menu-row-gap)]">
                        {children}
                    </SelectPrimitive.List>
                </SelectPrimitive.Popup>
            </SelectPrimitive.Positioner>
        </SelectPrimitive.Portal>
    );
}

function SelectLabel({
    className,
    ...props
}: SelectPrimitive.GroupLabel.Props) {
    return (
        <SelectPrimitive.GroupLabel
            data-slot="select-label"
            className={cn(MENU_LABEL_CLASS, className)}
            {...props}
        />
    );
}

function SelectItem({
    className,
    children,
    ...props
}: SelectPrimitive.Item.Props) {
    return (
        <SelectPrimitive.Item
            data-slot="select-item"
            className={cn(MENU_INDICATOR_ITEM_CLASS, className)}
            {...props}
        >
            <SelectPrimitive.ItemText className="flex flex-1 items-center gap-1.5">
                {/* String labels render through the symbol parser (issue #9834). */}
                {withSymbols(children)}
            </SelectPrimitive.ItemText>
            <span className={MENU_INDICATOR_SLOT_CLASS}>
                <SelectPrimitive.ItemIndicator>
                    <CheckIcon />
                </SelectPrimitive.ItemIndicator>
            </span>
        </SelectPrimitive.Item>
    );
}

function SelectSeparator({
    className,
    ...props
}: React.ComponentProps<typeof Separator>) {
    return (
        <Separator
            data-slot="select-separator"
            className={cn(
                MENU_SEPARATOR_CLASS,
                "data-[orientation=horizontal]:w-auto",
                className
            )}
            {...props}
        />
    );
}

export {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTrigger,
    SelectValue,
};
