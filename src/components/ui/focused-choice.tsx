import * as React from "react";
import { Button } from "~/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from "~/components/ui/dialog";
import { useFocusedChoiceConfirmHotkey } from "~/hooks/useFocusedChoiceConfirmHotkey";
import { HOTKEYS, type Hotkey } from "~/lib/hotkeys";
import { withSymbols } from "~/lib/oracle-text";
import { FocusedChoiceProvider } from "./focused-choice-context";
import type { ProtoAction } from "./focused-choice-prototype/layout-props";
import ProtoFocusedChoice from "./focused-choice-prototype/proto-focused-choice";
import { useProtoVariant } from "./focused-choice-prototype/proto-store";

export type FocusedChoiceAction = {
    label: string;
    onClick: () => void;
    disabled?: boolean;
    /** The hotkey that fires it, drawn on the button. */
    keycap?: Hotkey;
};

/** Enter presses the focused control here, and also toggles a checkbox. Space
 *  is the confirm key (`useFocusedChoiceConfirmHotkey`); the board's window
 *  hotkeys cancel Enter whatever its target, so it must not get that far. */
function keepPressKeys(e: React.KeyboardEvent) {
    if (e.key !== "Enter") return;
    e.stopPropagation();
    if (e.target instanceof HTMLInputElement && e.target.type === "checkbox") {
        e.preventDefault();
        e.target.click();
    }
}

/** The **Focused Choice** container (PRD issue #11621 § B, issue #11648): the
 *  one surface for every choice that takes the player's focus off the board.
 *
 *  It has NO frame (owner ruling on issue #11648): title, body and footer sit
 *  straight on the blurred board, as the opening-hand scene does. The layout
 *  box behind them is invisible but fixed, ONE size per viewport, and the
 *  footer has ONE layout — "Look at the board" on the left; Cancel, the
 *  counter and Confirm on the right, each in a slot that is mounted whether or
 *  not the choice uses it — so no control moves from one choice to the next.
 *  Anything else a choice offers belongs in its body.
 *
 *  Collapsing hides the surface without unmounting it: a half-made order
 *  survives the look at the board. The caller owns the flag
 *  (`useMinimizedChoice` on the board, where the controller carries the way
 *  back), and neither Escape nor a click outside answers or collapses a choice
 *  the game is waiting for. */
type FocusedChoiceProps = {
    collapsed: boolean;
    onCollapse: () => void;
    title: string;
    subtitle?: string;
    counter?: string;
    cancel?: ProtoAction;
    confirm?: ProtoAction;
    children: React.ReactNode;
    // PROTOTYPE (issue #15260): read by the variants only.
    alternative?: ProtoAction;
    status?: string;
    onMenu?: () => void;
    art?: string;
};

export default function FocusedChoice(props: FocusedChoiceProps) {
    const variant = useProtoVariant();
    return variant ? (
        <ProtoFocusedChoice variant={variant} {...props} />
    ) : (
        <TodayFocusedChoice {...props} />
    );
}

function TodayFocusedChoice({
    collapsed,
    onCollapse,
    title,
    subtitle,
    counter,
    cancel,
    confirm,
    children,
}: FocusedChoiceProps) {
    const titleRef = React.useRef<HTMLHeadingElement>(null);
    useFocusedChoiceConfirmHotkey(!collapsed, confirm);
    return (
        <Dialog open={!collapsed}>
            <DialogContent
                keepMounted
                showCloseButton={false}
                // On the (non-tabbable) title: opening lights no button.
                initialFocus={titleRef}
                className="flex h-[calc(100dvh-1rem)] max-h-none w-[calc(100vw-var(--right-piles-w,0px)-0.5rem)] max-w-6xl flex-col gap-0 rounded-none bg-transparent p-0 ring-0 sm:h-[min(36rem,calc(100dvh-1.5rem))]"
            >
                <FocusedChoiceProvider value={true}>
                    <div
                        data-slot="focused-choice-body"
                        onKeyDown={keepPressKeys}
                        className="flex min-h-0 flex-1 flex-col overflow-auto p-[0.2rem]"
                    >
                        {/* The heading centres WITH the content, so it sits right
                        above the cards and only the footer is pinned.
                        `my-auto`, not a centring parent: content taller than
                        the body stays reachable from its top. */}
                        <div className="my-auto flex w-full min-w-0 flex-col gap-8 short-viewport:gap-3">
                            <div className="flex flex-col items-center gap-1 px-4 text-center">
                                <DialogTitle
                                    ref={titleRef}
                                    tabIndex={-1}
                                    data-focused-choice-title
                                    style={{ outline: "none" }}
                                    className="text-xl font-semibold text-parchment sm:text-2xl"
                                >
                                    {withSymbols(title)}
                                </DialogTitle>
                                <DialogDescription
                                    className={
                                        subtitle ? "text-text-muted" : "sr-only"
                                    }
                                >
                                    {withSymbols(subtitle ?? title)}
                                </DialogDescription>
                            </div>
                            {children}
                        </div>
                    </div>

                    {/* Phone: two equal columns, the answer under the right thumb,
                    Cancel and the counter in a row of their own above. A
                    choice with no Cancel has the counter alone on that row,
                    across both columns (and no row at all while nothing is
                    counted). */}
                    <div
                        data-focused-choice-footer
                        onKeyDown={keepPressKeys}
                        className="mx-auto grid w-full max-w-2xl shrink-0 grid-cols-2 items-center gap-2 px-4 pb-2 sm:flex"
                    >
                        <div
                            data-slot-name="look"
                            className="order-3 flex sm:order-none sm:mr-auto"
                        >
                            <Button
                                type="button"
                                variant="secondary"
                                size="large"
                                keycap={HOTKEYS.collapsePrompt}
                                onClick={onCollapse}
                                className="w-full px-2 sm:px-4"
                            >
                                Look at the board
                            </Button>
                        </div>
                        {/* No Cancel: on a phone its slot is not a 44px gap beside
                        the counter (issue #11650); the slot stays mounted for
                        the desktop footer. */}
                        <div
                            data-slot-name="cancel"
                            className={`order-1 min-h-11 sm:order-none sm:flex sm:min-h-0 ${cancel ? "flex" : "hidden"}`}
                        >
                            {cancel && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="large"
                                    onClick={cancel.onClick}
                                    disabled={cancel.disabled}
                                    keycap={cancel.keycap}
                                    className="w-full"
                                >
                                    {cancel.label}
                                </Button>
                            )}
                        </div>
                        <div
                            data-slot-name="counter"
                            aria-live="polite"
                            className={`order-2 min-w-16 text-center type-secondary tabular-nums text-text-muted sm:order-none ${cancel ? "" : "col-span-2"} ${counter ? "" : "max-sm:hidden"}`}
                        >
                            {counter}
                        </div>
                        <div
                            data-slot-name="confirm"
                            className="order-4 flex sm:order-none"
                        >
                            {confirm && (
                                <Button
                                    type="button"
                                    variant="primary"
                                    size="large"
                                    onClick={confirm.onClick}
                                    disabled={confirm.disabled}
                                    keycap={
                                        confirm.keycap ?? HOTKEYS.passPriority
                                    }
                                    className="w-full sm:min-w-32"
                                >
                                    {confirm.label}
                                </Button>
                            )}
                        </div>
                    </div>
                </FocusedChoiceProvider>
            </DialogContent>
        </Dialog>
    );
}
