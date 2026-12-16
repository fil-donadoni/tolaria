import { FastForward, Hand } from "lucide-react";
import { Button } from "~/components/ui/button";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { Keycap } from "~/components/ui/keycap";
import type { ControllerAction } from "~/hooks/useControllerActions";
import { usePrimaryClickGuard } from "~/hooks/usePrimaryClickGuard";
import { ariaKeyShortcuts } from "~/lib/hotkeys";
import { controllerSecondaryVariant } from "~/lib/controller-action-tone";
import type { PodView } from "~/lib/controller-pod-view";

/** `aria-keyshortcuts` for a labelled control, from the declaration its
 *  keycap draws (issue #9833). */
function keyShortcuts(action: ControllerAction | undefined) {
    return action?.shortcut ? ariaKeyShortcuts(action.shortcut) : undefined;
}

/** The desktop pod's action row (issue #11645), one line at one height in
 *  every state: the primary button — always mounted, always first — then
 *  either a request's other answers or, on the player's own priority, the two
 *  standing passes. `controllerPodView` decides what goes where; this only
 *  draws it. Every tooltip here opens at once. */
export default function ControllerPodCommandRow({ view }: { view: PodView }) {
    const { primary, secondary, passes } = view;
    const { action } = primary;
    const isCta = primary.mark === "action";
    // A click landing just as the button morphs is dropped (issue #10973).
    const guardClick = usePrimaryClickGuard(action?.key);

    return (
        <div
            data-controller-pod-row
            className="flex h-16 shrink-0 items-stretch gap-2 px-3 pb-3 pt-1"
        >
            {/* `data-controller-primary` names it in every state — the seam
                `check:ui`'s game surfaces promise (issue #3651) — and its
                value says whether the screen is offering a move. A status
                stays CLICKABLE when the engine gave it a handler
                ("Auto-passing… (cancel)"). */}
            <ControlTooltip
                label={primary.tooltip.label}
                description={primary.tooltip.description}
                iconOnly
                trigger={
                    <Button
                        type="button"
                        data-controller-primary={primary.mark}
                        onClick={guardClick(action?.onClick)}
                        disabled={!action || action.disabled}
                        aria-keyshortcuts={keyShortcuts(action)}
                        variant={isCta && action ? action.tone : "secondary"}
                        size="large"
                        className="min-w-0 flex-1 px-3 py-0"
                    >
                        <span className="flex min-w-0 flex-col items-center leading-tight">
                            <span className="max-w-full truncate">
                                {primary.label}
                            </span>
                            {/* Keeps the two lines apart in the name. */}{" "}
                            {primary.sub && (
                                <span
                                    data-controller-primary-sub
                                    className="max-w-full truncate type-secondary font-normal"
                                >
                                    {primary.sub}
                                </span>
                            )}
                        </span>
                        {isCta && action?.shortcut && (
                            <Keycap hotkey={action.shortcut} />
                        )}
                    </Button>
                }
            />

            {secondary.map(({ action: other, label }) => (
                <ControlTooltip
                    key={other.key}
                    label={other.label}
                    description={other.description}
                    iconOnly
                    trigger={
                        <Button
                            type="button"
                            data-controller-pod-secondary={other.key}
                            onClick={other.onClick}
                            disabled={other.disabled}
                            aria-keyshortcuts={keyShortcuts(other)}
                            variant={controllerSecondaryVariant(other.tone)}
                            size="large"
                            className="px-2.5 py-0 text-xs"
                        >
                            {label}
                        </Button>
                    }
                />
            ))}

            {passes && (
                <>
                    <ControlTooltip
                        label="Pass Turn"
                        description={passes.turn?.description}
                        hotkey={passes.turn?.shortcut}
                        trigger={
                            <Button
                                type="button"
                                aria-label="Pass Turn"
                                data-controller-pod-pass="turn"
                                onClick={passes.turn?.onClick}
                                disabled={!passes.turn || passes.turn.disabled}
                                variant="secondary"
                                size="large"
                                className="w-11 px-0 py-0"
                            >
                                <FastForward className="size-5" aria-hidden />
                            </Button>
                        }
                    />
                    <ControlTooltip
                        label="Pass Until Action"
                        description={passes.untilAction?.description}
                        hotkey={passes.untilAction?.shortcut}
                        trigger={
                            <Button
                                type="button"
                                aria-label="Pass Until Action"
                                data-controller-pod-pass="until-action"
                                onClick={passes.untilAction?.onClick}
                                disabled={
                                    !passes.untilAction ||
                                    passes.untilAction.disabled
                                }
                                variant="secondary"
                                size="large"
                                className="w-11 px-0 py-0"
                            >
                                <Hand className="size-5" aria-hidden />
                            </Button>
                        }
                    />
                </>
            )}
        </div>
    );
}
