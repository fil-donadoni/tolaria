import { withSymbols } from "~/lib/oracle-text";
import { Button } from "~/components/ui/button";
import { FastForward, Hand } from "lucide-react";
import { usePrimaryClickGuard } from "~/hooks/usePrimaryClickGuard";
import type { ControllerCommandSlots } from "~/lib/controller-action-slots";
import { controllerSecondaryVariant } from "~/lib/controller-action-tone";

/** The landscape-compact strip's command stack (#1769) — the vertical
 *  counterpart of {@link ControllerCommandRow}.
 *
 *  Same variant-D idioms, rotated: ONE morphing primary call-to-action (the
 *  first actionable contextual action beats Pass), an always-mounted Pass-Turn
 *  control that greys out instead of unmounting, and any remaining actions as
 *  small side pills. Nothing here decides WHICH action goes where —
 *  {@link selectCommandSlots} does, exactly as for portrait, so the morphing
 *  rule has ONE implementation and stays unit tested away from React.
 *
 *  Every button dispatches the descriptor's own `onClick`, i.e. the IDENTICAL
 *  mutation the desktop pod dispatches. View layer only.
 *
 *  **Why the primary gets its own line.** The rail is ~10rem wide, so pairing
 *  the CTA with Pass Turn on one line (the portrait arrangement) would leave
 *  the CTA ~7rem — enough to ellipsise "Confirm Attackers (12)" down to
 *  uselessness. Giving the primary the full rail width fits the widest real
 *  label, and Pass Turn drops to its own full-width row below, where it is also
 *  a far bigger touch target than the portrait circle. */
export default function ControllerStripCommandStack({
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
            data-controller-strip-command-stack
            className="flex flex-col gap-1.5"
        >
            {/* `h-11` (44px, #1770 mobile QA sweep): was `h-7` (28px), well
                below the touch-target floor. */}
            {secondary.map((action) => (
                <Button
                    key={action.key}
                    type="button"
                    onClick={action.onClick}
                    disabled={action.disabled}
                    variant={controllerSecondaryVariant(action.tone)}
                    size="large"
                    className="w-full"
                >
                    <span className="min-w-0 truncate">
                        {withSymbols(action.label)}
                    </span>
                </Button>
            ))}

            {/* The primary slot. A status pill (waiting / auto-passing) is
                informative chrome rather than a call-to-action, but it stays
                CLICKABLE when the engine gave it a real handler — cancelling
                auto-pass is a tap on that pill. `data-controller-primary` is
                the same seam `ControllerCommandRow` carries, so `check:ui`'s
                one promise addresses whichever arrangement is mounted (issue
                #3651). */}
            {!primary && statusPill ? (
                <Button
                    type="button"
                    data-controller-primary="status"
                    onClick={guardClick(statusPill.onClick)}
                    disabled={statusPill.disabled}
                    variant="secondary"
                    size="large"
                    className="w-full"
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
                    className="w-full"
                >
                    <span className="min-w-0 truncate">
                        {withSymbols(primary?.label ?? "Pass")}
                    </span>
                </Button>
            )}

            {/* `h-11` (44px, #1770 mobile QA sweep): was `h-9` (36px), below
                the touch-target floor. */}
            <Button
                type="button"
                aria-label="Pass Turn"
                onClick={passTurn?.onClick}
                disabled={!passTurn || passTurn.disabled}
                // A quiet edge, not `danger` (ADR 0103 §3, issue #2727):
                // passing the turn is the most routine action on the board and
                // never deserved a warning edge. The one loud control in this
                // stack is the ivory plate above. `border-strong` rather than
                // the decorative `--hairline` pair — a control edge is bound by
                // WCAG 1.4.11 at 3:1 (round-2 review; see `.btn-base` in
                // `src/index.css`).
                variant="secondary"
                size="large"
                className="w-full"
            >
                <FastForward className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Pass Turn
            </Button>

            {/* Pass Until Action (issue #5782): Pass Turn's soft sibling, same
                quiet edge, always mounted so the stack never reflows. */}
            <Button
                type="button"
                aria-label="Pass Until Action"
                onClick={passUntilAction?.onClick}
                disabled={!passUntilAction || passUntilAction.disabled}
                variant="secondary"
                size="large"
                className="w-full"
            >
                <Hand className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Until Action
            </Button>
        </div>
    );
}
