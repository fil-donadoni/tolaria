import { FastForward, Hand } from "lucide-react";
import { Button } from "~/components/ui/button";
import { usePrimaryClickGuard } from "~/hooks/usePrimaryClickGuard";
import { controllerSecondaryVariant } from "~/lib/controller-action-tone";
import type { PodView } from "~/lib/controller-pod-view";
import { withSymbols } from "~/lib/oracle-text";

/** The landscape strip's command stack (#1769, issue #11646) — the vertical
 *  counterpart of `ControllerCommandRow`, drawn from the same {@link PodView}
 *  as the desktop pod: the primary first and always mounted, then a request's
 *  other answers or, on the player's own priority, the two standing passes.
 *
 *  **Why the primary gets its own line.** The rail is ~6rem wide, so every
 *  control takes the full rail width: a long label wraps to two lines, and each
 *  control is a far bigger touch target than a circle. Every button
 *  dispatches the descriptor's own `onClick`, the IDENTICAL mutation the
 *  desktop pod dispatches. View layer only. */
export default function ControllerStripCommandStack({
    view,
}: {
    view: PodView;
}) {
    const { primary, secondary, passes } = view;
    const { action } = primary;
    // A click landing just as the primary morphs is dropped (issue #10973).
    const guardClick = usePrimaryClickGuard(action?.key);

    return (
        <div
            data-controller-strip-command-stack
            className="flex flex-col gap-1.5"
        >
            {/* `data-controller-primary` is the same seam the portrait row
                carries, so `check:ui`'s one promise addresses whichever
                arrangement is mounted (issue #3651). */}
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
                className="w-full px-2"
            >
                <span className="flex min-w-0 flex-col items-center leading-tight">
                    {/* Two lines, not a cut: a collapsed choice's only way
                        back reads "Back to the choice" (issue #11648). No icon
                        here: the column is too narrow for both. */}
                    <span className="line-clamp-2 max-w-full text-center whitespace-normal">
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

            {secondary.map(({ action: other, label }) => (
                <Button
                    key={other.key}
                    type="button"
                    onClick={other.onClick}
                    disabled={other.disabled}
                    variant={controllerSecondaryVariant(other.tone)}
                    size="large"
                    className="w-full"
                >
                    <span className="min-w-0 truncate">{label}</span>
                </Button>
            ))}

            {passes && (
                <>
                    <Button
                        type="button"
                        aria-label="Pass Turn"
                        onClick={passes.turn?.onClick}
                        disabled={!passes.turn || passes.turn.disabled}
                        variant="secondary"
                        size="large"
                        className="w-full"
                    >
                        <FastForward
                            className="size-3.5 shrink-0"
                            aria-hidden
                        />
                        Pass Turn
                    </Button>
                    <Button
                        type="button"
                        aria-label="Pass Until Action"
                        onClick={passes.untilAction?.onClick}
                        disabled={
                            !passes.untilAction || passes.untilAction.disabled
                        }
                        variant="secondary"
                        size="large"
                        className="w-full"
                    >
                        <Hand className="size-3.5 shrink-0" aria-hidden />
                        Until Action
                    </Button>
                </>
            )}
        </div>
    );
}
