import * as React from "react";
import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { CheckIcon, ChevronRightIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { withSymbols } from "~/lib/oracle-text";
import type { Hotkey } from "~/lib/hotkeys";
import { Keycap } from "@/components/ui/keycap";
import { Separator } from "@/components/ui/separator";
import {
    MENU_INDICATOR_ITEM_CLASS,
    MENU_INDICATOR_SLOT_CLASS,
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
    MENU_POPUP_CLASS,
    MENU_SEPARATOR_CLASS,
    MENU_SHORTCUT_CLASS,
    MENU_SUB_TRIGGER_CLASS,
} from "@/components/ui/menu-recipes";

/**
 * THE dropdown menu (PRD #11621 §I, issue #11623): the shadcn (base-ui
 * flavour) menu, opened by a trigger the caller supplies. base-ui owns the
 * behaviour — Enter / Space / ArrowDown open it, arrows move the highlight,
 * Escape and an outside press close it, focus returns to the trigger. The
 * look is the ONE menu row the context menu and the select list share
 * (`menu-recipes.ts`, owner ruling J on issue #11664): optional icon, label,
 * optional shortcut keycap, separator, destructive item last; a check mark
 * only ever marks a selected state, on the right.
 */
function DropdownMenu({ ...props }: MenuPrimitive.Root.Props) {
    return <MenuPrimitive.Root data-slot="dropdown-menu" {...props} />;
}

function DropdownMenuTrigger({ ...props }: MenuPrimitive.Trigger.Props) {
    return (
        <MenuPrimitive.Trigger data-slot="dropdown-menu-trigger" {...props} />
    );
}

function DropdownMenuContent({
    className,
    align = "start",
    alignOffset = 0,
    side = "bottom",
    sideOffset = 4,
    ...props
}: MenuPrimitive.Popup.Props &
    Pick<
        MenuPrimitive.Positioner.Props,
        "align" | "alignOffset" | "side" | "sideOffset"
    >) {
    return (
        <MenuPrimitive.Portal>
            <MenuPrimitive.Positioner
                className="isolate z-modal-peak outline-none"
                align={align}
                alignOffset={alignOffset}
                side={side}
                sideOffset={sideOffset}
            >
                <MenuPrimitive.Popup
                    data-slot="dropdown-menu-content"
                    className={cn("z-modal-peak", MENU_POPUP_CLASS, className)}
                    {...props}
                />
            </MenuPrimitive.Positioner>
        </MenuPrimitive.Portal>
    );
}

function DropdownMenuGroup({ ...props }: MenuPrimitive.Group.Props) {
    return <MenuPrimitive.Group data-slot="dropdown-menu-group" {...props} />;
}

function DropdownMenuLabel({
    className,
    inset,
    ...props
}: MenuPrimitive.GroupLabel.Props & { inset?: boolean }) {
    return (
        <MenuPrimitive.GroupLabel
            data-slot="dropdown-menu-label"
            data-inset={inset}
            className={cn(MENU_LABEL_CLASS, className)}
            {...props}
        />
    );
}

function DropdownMenuItem({
    className,
    inset,
    variant = "default",
    children,
    ...props
}: MenuPrimitive.Item.Props & {
    inset?: boolean;
    variant?: "default" | "destructive";
}) {
    return (
        <MenuPrimitive.Item
            data-slot="dropdown-menu-item"
            data-inset={inset}
            data-variant={variant}
            className={cn(MENU_ITEM_CLASS, className)}
            {...props}
        >
            {/* String labels render through the symbol parser (issue #9834). */}
            {withSymbols(children)}
        </MenuPrimitive.Item>
    );
}

function DropdownMenuCheckboxItem({
    className,
    children,
    inset,
    ...props
}: MenuPrimitive.CheckboxItem.Props & { inset?: boolean }) {
    return (
        <MenuPrimitive.CheckboxItem
            data-slot="dropdown-menu-checkbox-item"
            data-inset={inset}
            className={cn(MENU_INDICATOR_ITEM_CLASS, className)}
            {...props}
        >
            <span className={MENU_INDICATOR_SLOT_CLASS}>
                <MenuPrimitive.CheckboxItemIndicator>
                    <CheckIcon />
                </MenuPrimitive.CheckboxItemIndicator>
            </span>
            {withSymbols(children)}
        </MenuPrimitive.CheckboxItem>
    );
}

function DropdownMenuRadioGroup({ ...props }: MenuPrimitive.RadioGroup.Props) {
    return (
        <MenuPrimitive.RadioGroup
            data-slot="dropdown-menu-radio-group"
            {...props}
        />
    );
}

function DropdownMenuRadioItem({
    className,
    children,
    inset,
    ...props
}: MenuPrimitive.RadioItem.Props & { inset?: boolean }) {
    return (
        <MenuPrimitive.RadioItem
            data-slot="dropdown-menu-radio-item"
            data-inset={inset}
            className={cn(MENU_INDICATOR_ITEM_CLASS, className)}
            {...props}
        >
            <span className={MENU_INDICATOR_SLOT_CLASS}>
                <MenuPrimitive.RadioItemIndicator>
                    <CheckIcon />
                </MenuPrimitive.RadioItemIndicator>
            </span>
            {withSymbols(children)}
        </MenuPrimitive.RadioItem>
    );
}

function DropdownMenuSeparator({
    className,
    ...props
}: React.ComponentProps<typeof Separator>) {
    return (
        <Separator
            data-slot="dropdown-menu-separator"
            className={cn(
                MENU_SEPARATOR_CLASS,
                "data-[orientation=horizontal]:w-auto",
                className
            )}
            {...props}
        />
    );
}

/** The row's shortcut, drawn by THE keycap from the hotkey's declaration —
 *  never a hand-typed `<kbd>` (`keycap-single-source.guard.test.ts`). */
function DropdownMenuShortcut({
    hotkey,
    className,
}: {
    hotkey: Hotkey;
    className?: string;
}) {
    return (
        <Keycap
            hotkey={hotkey}
            className={cn(MENU_SHORTCUT_CLASS, className)}
        />
    );
}

function DropdownMenuSub({ ...props }: MenuPrimitive.SubmenuRoot.Props) {
    return (
        <MenuPrimitive.SubmenuRoot data-slot="dropdown-menu-sub" {...props} />
    );
}

function DropdownMenuSubTrigger({
    className,
    inset,
    children,
    ...props
}: MenuPrimitive.SubmenuTrigger.Props & { inset?: boolean }) {
    return (
        <MenuPrimitive.SubmenuTrigger
            data-slot="dropdown-menu-sub-trigger"
            data-inset={inset}
            className={cn(MENU_SUB_TRIGGER_CLASS, className)}
            {...props}
        >
            {withSymbols(children)}
            <ChevronRightIcon className="ml-auto" />
        </MenuPrimitive.SubmenuTrigger>
    );
}

function DropdownMenuSubContent({
    side = "right",
    alignOffset = -4,
    sideOffset = 0,
    ...props
}: React.ComponentProps<typeof DropdownMenuContent>) {
    return (
        <DropdownMenuContent
            data-slot="dropdown-menu-sub-content"
            side={side}
            alignOffset={alignOffset}
            sideOffset={sideOffset}
            {...props}
        />
    );
}

export {
    DropdownMenu,
    DropdownMenuTrigger,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuLabel,
    DropdownMenuItem,
    DropdownMenuCheckboxItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuShortcut,
    DropdownMenuSub,
    DropdownMenuSubTrigger,
    DropdownMenuSubContent,
};
