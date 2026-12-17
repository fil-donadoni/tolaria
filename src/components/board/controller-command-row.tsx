import { FastForward, Hand, Maximize2 } from "lucide-react";
import { Button } from "~/components/ui/button";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { usePrimaryClickGuard } from "~/hooks/usePrimaryClickGuard";
import { controllerSecondaryVariant } from "~/lib/controller-action-tone";
import type { PodView } from "~/lib/controller-pod-view";
import { HOTKEYS } from "~/lib/hotkeys";
import { withSymbols } from "~/lib/oracle-text";

/** The command row floating above the portrait tab bar (variant D, #1759),
 *  drawn from the SAME {@link PodView} as the desktop pod (issue #11646): the
 *  primary button is always mounted and first, then a request's other answers
 *  or, on the player's own priority, the two standing passes. Nothing here
 *  decides which action goes where — `controllerPodView` does — and every
 *  button dispatches the descriptor's own `onClick`, the IDENTICAL mutation
 *  the pod dispatches. View layer only.
 *
 *  **Nothing may overflow a 390px viewport.** DECLARE_ATTACKERS is the widest
 *  real state — "Confirm Attackers (12)" in the primary, "Attack all" beside
 *  it, plus the circular passes — so the row WRAPS: the other answers fall to
 *  their own line, and the primary + passes stay glued together in a group
 *  narrow enough to fit any phone on one line. */
export default function ControllerCommandRow({ view }: { view: PodView }) {
    const { primary, secondary, passes } = view;
    const { action } = primary;
    // A click landing just as the primary morphs is dropped (issue #10973).
    const guardClick = usePrimaryClickGuard(action?.key);

    return (
        <div
            data-controller-command-row
            className="mx-3 mb-2 flex flex-wrap items-center justify-center gap-2"
        >
            {secondary.map(({ action: other, label }) => (
                <Button
                    key={other.key}
                    type="button"
                    onClick={other.onClick}
                    disabled={other.disabled}
                    variant={controllerSecondaryVariant(other.tone)}
                    size="large"
                    className="min-w-0 max-w-full shrink"
                >
                    <span className="min-w-0 truncate">{label}</span>
                </Button>
            ))}

            <div
                data-controller-primary-group
                className="flex min-w-0 max-w-full items-center gap-2"
            >
                {/* `data-controller-primary` is the seam `check:ui`'s game
                    surfaces promise (issue #3651); its value says whether the
                    screen offers a move. A status stays CLICKABLE when the
                    engine gave it a handler ("Auto-passing… (cancel)"). */}
                <Button
                    type="button"
                    data-controller-primary={primary.mark}
                    onClick={guardClick(action?.onClick)}
                    disabled={!action || action.disabled}
                    variant={
                        primary.mark === "action" && action
                            ? action.tone
                            : "secondary"
                    }
                    size="large"
                    className="min-w-44 shrink"
                >
                    {primary.icon === "back" && (
                        <Maximize2 className="size-4" aria-hidden />
                    )}
                    <span className="flex min-w-0 flex-col items-center leading-tight">
                        <span className="max-w-full truncate">
                            {withSymbols(primary.label)}
                        </span>
                        {primary.sub && (
                            <span
                                data-controller-primary-sub
                                className="max-w-full truncate type-secondary font-normal"
                            >
                                {primary.sub}
                            </span>
                        )}
                    </span>
                </Button>

                {passes && (
                    <>
                        <ControlTooltip
                            label="Pass Turn"
                            hotkey={HOTKEYS.passTurn}
                            trigger={
                                <Button
                                    type="button"
                                    aria-label="Pass Turn"
                                    onClick={passes.turn?.onClick}
                                    disabled={
                                        !passes.turn || passes.turn.disabled
                                    }
                                    variant="secondary"
                                    size="icon-large"
                                >
                                    <FastForward
                                        className="size-4"
                                        aria-hidden
                                    />
                                </Button>
                            }
                        />
                        <ControlTooltip
                            label="Pass Until Action"
                            hotkey={HOTKEYS.passUntilAction}
                            trigger={
                                <Button
                                    type="button"
                                    aria-label="Pass Until Action"
                                    onClick={passes.untilAction?.onClick}
                                    disabled={
                                        !passes.untilAction ||
                                        passes.untilAction.disabled
                                    }
                                    variant="secondary"
                                    size="icon-large"
                                >
                                    <Hand className="size-4" aria-hidden />
                                </Button>
                            }
                        />
                    </>
                )}
            </div>
        </div>
    );
}
