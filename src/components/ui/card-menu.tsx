import * as React from "react";
import { Menu as MenuPrimitive } from "@base-ui/react/menu";

import { cn } from "@/lib/utils";

/**
 * THE Card Menu's parts (PRD #11621 §B, issue #11652): bars glued to a card,
 * or mana symbols floating over it. base-ui owns the behaviour — arrows move
 * the highlight, Enter picks, Escape and an outside press close — and the
 * viewport clamp. Its own form, not the shared menu row (`menu-recipes.ts`):
 * each ability is a bar of its own, with no frame around the list.
 *
 * It opens from a left click the caller handles (`useCardMenu`), so it has no
 * trigger part: the right click stays the card preview's.
 */
function CardMenu({
    onClose,
    ...props
}: Omit<MenuPrimitive.Root.Props, "open" | "onOpenChange"> & {
    onClose: () => void;
}) {
    return (
        <MenuPrimitive.Root
            open
            onOpenChange={(open, details) => {
                if (open) return;
                // base-ui's hover-to-open close: with no trigger part, moving
                // the pointer off the menu would shut it.
                if (details.reason === "trigger-hover") {
                    details.cancel();
                    return;
                }
                onClose();
            }}
            {...props}
        />
    );
}

/** Where a menu with no card on screen opens: the middle of the viewport. */
const VIEWPORT_CENTER = {
    getBoundingClientRect: () =>
        new DOMRect(window.innerWidth / 2, window.innerHeight / 2, 0, 0),
};

const VIEWPORT_MARGIN = 8;

/** Pulls the popup back over its anchor, centre on centre. */
const overAnchor: MenuPrimitive.Positioner.Props["sideOffset"] = ({
    anchor,
    positioner,
}) => -(anchor.height + positioner.height) / 2;

/** The menu is portalled out of the card, but React still bubbles its events to
 *  it: a pick must not also click the card. And while it is open the keyboard
 *  is its own (Space picks, it does not pass Priority); Escape goes through,
 *  since the dismissal listens on the document. */
const stop = (e: React.SyntheticEvent) => e.stopPropagation();
function keepKeys(e: React.KeyboardEvent) {
    if (e.key !== "Escape") e.stopPropagation();
}

function CardMenuContent({
    placement,
    anchor,
    className,
    ...props
}: MenuPrimitive.Popup.Props & {
    /** `beside` the card, or `over` it, centred. */
    placement: "beside" | "over";
    anchor: Element | null;
}) {
    const over = placement === "over" || !anchor;
    return (
        // The layer sits on the portal so the modal backdrop covers the board
        // too: a raised permanent or the pod must not take the closing press.
        <MenuPrimitive.Portal className="relative z-modal-peak">
            <MenuPrimitive.Positioner
                className="isolate z-modal-peak outline-none"
                anchor={anchor ?? VIEWPORT_CENTER}
                side={over ? "bottom" : "right"}
                align={over ? "center" : "start"}
                sideOffset={over ? overAnchor : VIEWPORT_MARGIN}
                collisionPadding={VIEWPORT_MARGIN}
                collisionAvoidance={
                    over
                        ? { side: "none", align: "shift" }
                        : { side: "flip", align: "shift" }
                }
                onClick={stop}
                onPointerDown={stop}
                onMouseDown={stop}
                onTouchStart={stop}
                onContextMenu={stop}
                onKeyDown={keepKeys}
            >
                <MenuPrimitive.Popup
                    data-slot="card-menu-content"
                    data-placement={placement}
                    className={cn(
                        // The popup only holds focus until an arrow moves it: the
                        // ring (an unlayered rule) belongs to the picks.
                        "flex max-h-(--available-height) max-w-(--available-width) outline-none!",
                        placement === "over"
                            ? "flex-col items-center gap-2"
                            : "flex-col items-start gap-1 overflow-y-auto",
                        className
                    )}
                    onKeyDown={
                        placement === "over" ? undefined : moveAcrossSymbols
                    }
                    {...props}
                />
            </MenuPrimitive.Positioner>
        </MenuPrimitive.Portal>
    );
}

/** Left and Right walk the symbols of one bar; Up and Down, which base-ui owns,
 *  walk every pick of the menu. Symbols floating on their own are a horizontal
 *  menu, whose Left and Right are base-ui's: a second handler skips one. */
function moveAcrossSymbols(e: React.KeyboardEvent<HTMLElement>) {
    const step =
        e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : undefined;
    const current = document.activeElement?.closest<HTMLElement>(
        '[data-slot="card-menu-symbol"]'
    );
    const row = current?.closest('[data-slot="card-menu-symbols"]');
    if (!step || !current || !row) return;
    const symbols = [
        ...row.querySelectorAll<HTMLElement>('[data-slot="card-menu-symbol"]'),
    ];
    const next = symbols[symbols.indexOf(current) + step];
    if (!next) return;
    e.preventDefault();
    next.focus();
}

const BAR_CLASS =
    "flex min-h-[var(--menu-row-h)] w-full max-w-96 items-center rounded-control border border-border-strong bg-surface px-3 py-1.5 text-left text-sm leading-snug text-text shadow-raised";

/** One ability as a bar: its whole text, wrapping at the fixed maximum width. */
function CardMenuBar({
    className,
    children,
    ...props
}: MenuPrimitive.Item.Props) {
    return (
        <MenuPrimitive.Item
            data-slot="card-menu-bar"
            className={cn(
                BAR_CLASS,
                "cursor-pointer outline-none select-none data-highlighted:border-accent data-highlighted:bg-surface-elevated",
                className
            )}
            {...props}
        >
            {/* One text flow: symbols are inline images, and a flex child each
                would break the sentence into columns. */}
            <span>{children}</span>
        </MenuPrimitive.Item>
    );
}

/** A bar that holds a mana choice: the ability's text, then its symbols. */
function CardMenuChoiceBar({
    label,
    children,
    className,
    ...props
}: Omit<MenuPrimitive.Group.Props, "children"> & {
    label: React.ReactNode;
    children: React.ReactNode;
}) {
    return (
        <MenuPrimitive.Group
            data-slot="card-menu-choice-bar"
            className={cn(BAR_CLASS, "flex-wrap gap-x-3 gap-y-1", className)}
            {...props}
        >
            <MenuPrimitive.GroupLabel render={<span />} aria-hidden>
                {label}
            </MenuPrimitive.GroupLabel>
            {children}
        </MenuPrimitive.Group>
    );
}

/** The row of symbols of one mana choice. */
function CardMenuSymbols({ className, ...props }: React.ComponentProps<"div">) {
    return (
        <div
            data-slot="card-menu-symbols"
            className={cn(
                "flex flex-wrap items-start justify-center gap-1.5",
                className
            )}
            {...props}
        />
    );
}

/** One mana option: its symbols, and under them what it costs when that is
 *  more than the tap. */
function CardMenuSymbol({
    caption,
    className,
    children,
    ...props
}: MenuPrimitive.Item.Props & { caption?: React.ReactNode }) {
    return (
        <MenuPrimitive.Item
            data-slot="card-menu-symbol"
            className={cn(
                "group/card-menu-symbol flex min-h-[var(--touch-min)] min-w-[var(--touch-min)] cursor-pointer flex-col items-center gap-1 outline-none select-none",
                // The focus ring follows the corner it is drawn around.
                caption ? "rounded-control" : "rounded-round",
                className
            )}
            {...props}
        >
            <span className="inline-flex items-center rounded-round shadow-resting transition-transform duration-100 group-data-highlighted/card-menu-symbol:scale-110 group-data-highlighted/card-menu-symbol:ring-2 group-data-highlighted/card-menu-symbol:ring-accent">
                {children}
            </span>
            {caption && <CardMenuCaption>{caption}</CardMenuCaption>}
        </MenuPrimitive.Item>
    );
}

/** A short line of text floating over the board, on its own plate. */
function CardMenuCaption({
    className,
    ...props
}: React.ComponentProps<"span">) {
    return (
        <span
            data-slot="card-menu-caption"
            className={cn(
                "max-w-72 rounded-control bg-surface px-2 py-0.5 text-center text-xs text-text shadow-resting",
                className
            )}
            {...props}
        />
    );
}

export {
    CardMenu,
    CardMenuBar,
    CardMenuCaption,
    CardMenuChoiceBar,
    CardMenuContent,
    CardMenuSymbol,
    CardMenuSymbols,
};
