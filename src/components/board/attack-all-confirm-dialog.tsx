// surface-form: focused-choice
import type { AttackAllConfirm } from "~/hooks/useControllerActions";
import FocusedChoice from "~/components/ui/focused-choice";
import { useLocalFocusedChoice } from "~/hooks/useLocalFocusedChoice";

/** Confirmation for the Space-triggered "Attack with all" (design 2026-07-23).
 *  During DECLARE_ATTACKERS the Space hotkey now offers to send in every
 *  eligible creature instead of skipping the attack, so it is gated here —
 *  Space is the same reflex keystroke that used to mean "Skip Attack", and
 *  declaring a whole board of attackers by accident is not recoverable once
 *  confirmed. The pod's own "Attack with all" button bypasses this dialog: a
 *  click is already a deliberate act.
 *
 *  Rendered by whichever controller surface is mounted (pod or bottom bar);
 *  exactly one of them mounts, so the dialog never doubles. */
export default function AttackAllConfirmDialog({
    confirm: state,
}: {
    confirm: AttackAllConfirm;
}) {
    const { collapsed, collapse } = useLocalFocusedChoice(
        "Attack with all",
        state.open
    );
    if (!state.open) return null;
    return (
        <FocusedChoice
            collapsed={collapsed}
            onCollapse={collapse}
            title="Attack with all"
            subtitle={`Declare ${state.eligibleCount} creature${
                state.eligibleCount === 1 ? "" : "s"
            } as attackers`}
            cancel={{ label: "Cancel", onClick: () => state.cancel() }}
            confirm={{ label: "Attack", onClick: () => state.confirm() }}
        >
            <div />
        </FocusedChoice>
    );
}
