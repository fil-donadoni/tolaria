import * as React from "react";
import { Button } from "~/components/ui/button";
import GameDialog from "~/components/ui/game-dialog";
import { HOTKEYS } from "~/lib/hotkeys";

export type FocusedChoiceAction = {
    label: string;
    onClick: () => void;
    disabled?: boolean;
};

/** Space and Enter press the focused control here. The board's window hotkeys
 *  cancel both whatever their target, so they must not get that far. */
function keepPressKeys(e: React.KeyboardEvent) {
    if (e.key === " " || e.key === "Enter") e.stopPropagation();
}

/** The **Focused Choice** container (PRD issue #11621 § B, issue #11648): the
 *  one dialog for every choice that takes the player's focus off the board.
 *
 *  The box has ONE size per viewport and the footer has ONE layout — "Look at
 *  the board" on the left; Cancel, the counter and Confirm on the right, each
 *  in a slot that is mounted whether or not the choice uses it — so no control
 *  moves from one choice to the next. Anything else a choice offers belongs in
 *  its body.
 *
 *  Collapsing hides the box without unmounting it: a half-made order survives
 *  the look at the board. The caller owns the flag (`useMinimizedChoice` on
 *  the board, where the controller pod carries the way back), and neither
 *  Escape nor a click outside answers or collapses a choice the game is
 *  waiting for. */
export default function FocusedChoice({
    collapsed,
    onCollapse,
    title,
    subtitle,
    counter,
    cancel,
    confirm,
    children,
}: {
    collapsed: boolean;
    onCollapse: () => void;
    title: string;
    subtitle?: string;
    /** How far along the selection is, "1 of 2"; omit when nothing counts. */
    counter?: string;
    /** Omit on a forced choice. */
    cancel?: FocusedChoiceAction;
    confirm: FocusedChoiceAction;
    children: React.ReactNode;
}) {
    return (
        <GameDialog
            open={!collapsed}
            keepMounted
            dismissable={false}
            size="focused"
            density="comfortable"
            title={title}
            subtitle={subtitle}
            footer={
                <div
                    data-focused-choice-footer
                    onKeyDown={keepPressKeys}
                    className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between"
                >
                    <div data-slot-name="look" className="flex">
                        <Button
                            type="button"
                            variant="secondary"
                            size="large"
                            keycap={HOTKEYS.collapsePrompt}
                            onClick={onCollapse}
                            className="w-full"
                        >
                            Look at the board
                        </Button>
                    </div>
                    <div className="flex items-center justify-end gap-2">
                        <div data-slot-name="cancel" className="flex">
                            {cancel && (
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="large"
                                    onClick={cancel.onClick}
                                    disabled={cancel.disabled}
                                >
                                    {cancel.label}
                                </Button>
                            )}
                        </div>
                        <div
                            data-slot-name="counter"
                            aria-live="polite"
                            className="min-w-16 text-center type-secondary tabular-nums text-text-muted"
                        >
                            {counter}
                        </div>
                        <div data-slot-name="confirm" className="flex">
                            <Button
                                type="button"
                                variant="primary"
                                size="large"
                                onClick={confirm.onClick}
                                disabled={confirm.disabled}
                                className="min-w-32"
                            >
                                {confirm.label}
                            </Button>
                        </div>
                    </div>
                </div>
            }
        >
            {/* `my-auto`, not a centring parent: content taller than the body
                stays reachable from its top. */}
            <div
                onKeyDown={keepPressKeys}
                className="my-auto flex w-full min-w-0 flex-col gap-4"
            >
                {children}
            </div>
        </GameDialog>
    );
}
