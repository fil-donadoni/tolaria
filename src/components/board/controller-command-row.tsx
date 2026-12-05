import { withSymbols } from "~/lib/oracle-text";
import { Button } from "~/components/ui/button";
import { FastForward, Hand } from "lucide-react";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { HOTKEYS } from "~/lib/hotkeys";
import { usePrimaryClickGuard } from "~/hooks/usePrimaryClickGuard";
import type { ControllerCommandSlots } from "~/lib/controller-action-slots";
import { controllerSecondaryVariant } from "~/lib/controller-action-tone";

/** The command row floating above the portrait tab bar (variant D, #1759).
 *
 *  Arena's model: ONE morphing primary call-to-action in a fixed centre slot
 *  (the first actionable contextual action beats Pass), an always-mounted
 *  circular Pass-Turn button that greys out instead of unmounting, and any
 *  remaining actions as small side pills. Nothing here decides WHICH action
 *  goes where — {@link selectCommandSlots} does, so the morphing rule is unit
 *  tested away from React.
 *
 *  Every button dispatches the descriptor's own `onClick`, i.e. the IDENTICAL
 *  mutation the desktop pod dispatches. View layer only.
 *
 *  **Nothing may overflow a 390px viewport.** DECLARE_ATTACKERS is the widest
 *  real state — "Confirm Attackers (12)" in the centre slot, "Attack with all
 *  (12)" as a side pill, plus the circular Pass Turn — which together exceed a
 *  phone's width. A centred non-wrapping row clips BOTH ends there (and a
 *  centred overflow leaves the left end permanently unreachable, scrollbar or
 *  not), so Pass Turn simply vanished. The row therefore WRAPS: side pills fall
 *  to their own line, and the primary + Pass Turn stay glued together in a
 *  group narrow enough to fit any phone on one line. */
export default function ControllerCommandRow({
    slots,
}: {
    slots: ControllerCommandSlots;
}) {
    const { primary, statusPill, secondary, passTurn, passUntilAction } = slots;
    // A click landing just as the centre slot morphs is dropped (issue
    // #10973) — keyed on whatever the slot shows, status pill included.
    const guardClick = usePrimaryClickGuard((primary ?? statusPill)?.key);

    return (
        <div
            data-controller-command-row
            className="mx-3 mb-2 flex flex-wrap items-center justify-center gap-2"
        >
            {/* `h-11` (44px, #1770 mobile QA sweep): was `h-9` (36px), below
                the touch-target floor the primary slot and Pass Turn already
                meet below. */}
            {secondary.map((action) => (
                <Button
                    key={action.key}
                    type="button"
                    onClick={action.onClick}
                    disabled={action.disabled}
                    variant={controllerSecondaryVariant(action.tone)}
                    size="large"
                    className="min-w-0 max-w-full shrink"
                >
                    <span className="min-w-0 truncate">
                        {withSymbols(action.label)}
                    </span>
                </Button>
            ))}

            {/* The primary group: centre slot + Pass Turn, kept on one line so
                the CTA and the always-available turn pass never separate. It is
                the row's widest atom and still fits a 390px phone, so it is
                never clipped — only the side pills above it wrap. */}
            <div
                data-controller-primary-group
                className="flex min-w-0 max-w-full items-center gap-2"
            >
                {/* The centre slot. A status pill (waiting / auto-passing) is
                informative chrome rather than a call-to-action, but it stays
                CLICKABLE when the engine gave it a real handler — cancelling
                auto-pass is a tap on that pill. `data-controller-primary`
                names the slot in either state: it is the seam `check:ui`'s
                game surfaces promise (issue #3651), and its value says which
                of the two the screen is showing. */}
                {!primary && statusPill ? (
                    <Button
                        type="button"
                        data-controller-primary="status"
                        onClick={guardClick(statusPill.onClick)}
                        disabled={statusPill.disabled}
                        variant="secondary"
                        size="large"
                        className="min-w-44 shrink"
                    >
                        <span className="min-w-0 truncate">
                            {withSymbols(statusPill.label)}
                        </span>
                    </Button>
                ) : (
                    <Button
                        type="button"
                        data-controller-primary="action"
                        onClick={guardClick(primary?.onClick)}
                        disabled={!primary || primary.disabled}
                        variant={primary?.tone ?? "primary"}
                        size="large"
                        className="min-w-44 shrink"
                    >
                        <span className="min-w-0 truncate">
                            {withSymbols(primary?.label ?? "Pass")}
                        </span>
                    </Button>
                )}

                {/* Icon-only: the name and the keycap ride in the tooltip
                    (issue #9833), from the same declaration the keydown
                    handler matches. */}
                <ControlTooltip
                    label="Pass Turn"
                    hotkey={HOTKEYS.passTurn}
                    trigger={
                        <Button
                            type="button"
                            aria-label="Pass Turn"
                            onClick={passTurn?.onClick}
                            disabled={!passTurn || passTurn.disabled}
                            variant="secondary"
                            size="icon-large"
                        >
                            <FastForward className="h-4 w-4" aria-hidden />
                        </Button>
                    }
                />

                {/* Pass Until Action (issue #5782): Pass Turn's soft sibling,
                    same geometry, always mounted so the row never reflows. */}
                <ControlTooltip
                    label="Pass Until Action"
                    hotkey={HOTKEYS.passUntilAction}
                    trigger={
                        <Button
                            type="button"
                            aria-label="Pass Until Action"
                            onClick={passUntilAction?.onClick}
                            disabled={
                                !passUntilAction || passUntilAction.disabled
                            }
                            variant="secondary"
                            size="icon-large"
                        >
                            <Hand className="h-4 w-4" aria-hidden />
                        </Button>
                    }
                />
            </div>
        </div>
    );
}
