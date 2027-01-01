import * as React from "react";
import { ArrowLeft, Eye, Menu } from "lucide-react";
import { Button } from "~/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from "~/components/ui/dialog";
import FocusedChoiceAnswer from "~/components/ui/focused-choice-answer";
import { useFocusedChoiceConfirmHotkey } from "~/hooks/useFocusedChoiceConfirmHotkey";
import { useSkipHotkey } from "~/hooks/useSkipHotkey";
import { HOTKEYS, type Hotkey } from "~/lib/hotkeys";
import { withSymbols } from "~/lib/oracle-text";
import { FocusedChoiceProvider } from "./focused-choice-context";

export type FocusedChoiceAction = {
    label: string;
    /** One line saying what an answer does, drawn under its label. */
    hint?: string;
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
 *  It has NO frame (owner ruling on issue #11648): everything sits straight on
 *  the blurred board. ONE layout (owner's pick on issue #15260): the ways out
 *  on top — Cancel and the Game menu left, "Look at the board" right — the
 *  title right above the content, and at the bottom only ANSWERS, centred
 *  plates with the counter above them. So no control moves from one choice to
 *  the next. Anything else a choice offers belongs in its body.
 *
 *  `cancel` backs out with nothing answered; an answer the game goes on from
 *  ("Mulligan", "Decline", "Cast" without the kicker) is the `alternative`.
 *
 *  Collapsing hides the surface without unmounting it: a half-made order
 *  survives the look at the board. The caller owns the flag
 *  (`useMinimizedChoice` on the board, where the controller carries the way
 *  back), and neither Escape nor a click outside answers or collapses a choice
 *  the game is waiting for. */
export default function FocusedChoice({
    collapsed,
    onCollapse,
    title,
    subtitle,
    status,
    counter,
    cancel,
    alternative,
    confirm,
    onMenu,
    children,
}: {
    collapsed: boolean;
    onCollapse: () => void;
    title: string;
    subtitle?: string;
    /** A live line about the rest of the table (the opponent's decision). */
    status?: string;
    counter?: string;
    cancel?: FocusedChoiceAction;
    /** The other answer, beside the primary one. With the skip key as its
     *  `keycap`, N gives it. */
    alternative?: FocusedChoiceAction;
    confirm?: FocusedChoiceAction;
    /** Opens the Game menu, where the scene covers the board's own. */
    onMenu?: () => void;
    children: React.ReactNode;
}) {
    const titleRef = React.useRef<HTMLHeadingElement>(null);
    useFocusedChoiceConfirmHotkey(!collapsed, confirm);
    useSkipHotkey(
        !collapsed &&
            alternative?.keycap === HOTKEYS.skip &&
            !alternative.disabled
            ? alternative.onClick
            : null
    );
    return (
        <Dialog open={!collapsed}>
            <DialogContent
                keepMounted
                showCloseButton={false}
                // On the (non-tabbable) title: opening lights no button.
                initialFocus={titleRef}
                // Centred on the SCREEN, not on the play area as the smaller
                // dialogs are: it covers the board's right column too.
                className="left-0! right-0! flex h-dvh max-h-none w-screen max-w-none flex-col gap-0 rounded-none bg-transparent p-0 ring-0"
            >
                <FocusedChoiceProvider value={true}>
                    {/* A phone on its side has no row to spare: there the ways
                        out float beside the title, and the strip lets touches
                        through between them. */}
                    <div
                        data-slot-name="ways-out"
                        onKeyDown={keepPressKeys}
                        className="flex shrink-0 items-start justify-between gap-2 p-3 sm:p-4 short-viewport:pointer-events-none short-viewport:absolute short-viewport:inset-x-0 short-viewport:top-0 short-viewport:z-10 short-viewport:p-2 short-viewport:*:pointer-events-auto"
                    >
                        <div className="flex gap-2">
                            {cancel && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="large"
                                    onClick={cancel.onClick}
                                    disabled={cancel.disabled}
                                    keycap={cancel.keycap}
                                >
                                    <ArrowLeft />
                                    {cancel.label}
                                </Button>
                            )}
                            {onMenu && (
                                <Button
                                    type="button"
                                    variant="secondary"
                                    size="large"
                                    onClick={onMenu}
                                >
                                    <Menu />
                                    Game menu
                                </Button>
                            )}
                        </div>
                        <div className="flex justify-end">
                            <Button
                                type="button"
                                variant="secondary"
                                size="large"
                                keycap={HOTKEYS.collapsePrompt}
                                onClick={onCollapse}
                                className="max-sm:px-2"
                            >
                                <Eye />
                                Look at the board
                            </Button>
                        </div>
                    </div>

                    <div
                        data-slot="focused-choice-body"
                        onKeyDown={keepPressKeys}
                        className="flex min-h-0 flex-1 flex-col overflow-auto p-1.5 sm:p-2"
                    >
                        {/* The heading centres WITH the content, so it sits
                            right above the cards. `my-auto`, not a centring
                            parent: content taller than the body stays
                            reachable from its top. */}
                        <div className="my-auto flex w-full min-w-0 flex-col gap-8 sm:px-4 short-viewport:gap-3">
                            <div className="flex min-w-0 flex-col items-center gap-1 px-4 text-center">
                                <DialogTitle
                                    ref={titleRef}
                                    tabIndex={-1}
                                    data-focused-choice-title
                                    style={{ outline: "none" }}
                                    className="type-section-title text-parchment sm:type-page-title short-viewport:type-section-title"
                                >
                                    {withSymbols(title)}
                                </DialogTitle>
                                <DialogDescription
                                    className={
                                        subtitle
                                            ? "type-body text-text-muted"
                                            : "sr-only"
                                    }
                                >
                                    {withSymbols(subtitle ?? title)}
                                </DialogDescription>
                                {status && (
                                    <p
                                        role="status"
                                        className="type-body text-text-muted"
                                    >
                                        {status}
                                    </p>
                                )}
                            </div>
                            {children}
                        </div>
                    </div>

                    <div
                        data-focused-choice-footer
                        onKeyDown={keepPressKeys}
                        className="flex shrink-0 flex-col items-center gap-3 p-3 sm:pb-8 short-viewport:gap-1.5 short-viewport:pb-2"
                    >
                        {/* Always mounted: a live region announces only what
                            changes inside it. */}
                        <span
                            data-slot-name="counter"
                            aria-live="polite"
                            className={
                                counter
                                    ? "text-center type-panel-title tabular-nums text-text"
                                    : "sr-only"
                            }
                        >
                            {counter}
                        </span>
                        <div className="flex w-full items-stretch justify-center gap-3">
                            {alternative && (
                                <FocusedChoiceAnswer action={alternative} />
                            )}
                            {confirm && (
                                <FocusedChoiceAnswer
                                    primary
                                    action={{
                                        ...confirm,
                                        keycap:
                                            confirm.keycap ??
                                            HOTKEYS.passPriority,
                                    }}
                                />
                            )}
                        </div>
                    </div>
                </FocusedChoiceProvider>
            </DialogContent>
        </Dialog>
    );
}
