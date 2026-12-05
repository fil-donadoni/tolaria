import { Button } from "~/components/ui/button";
import { Minus } from "lucide-react";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { useMinimizedChoice } from "~/hooks/useMinimizedChoice";
import { HOTKEYS } from "~/lib/hotkeys";

/** The caller-side `top-*`/`right-*` inset every real mount passes as
 *  `className` (`pending-choice-prompt.tsx`, `pile-division-picker.tsx`):
 *  positioning only, one source of truth so the two mounts cannot drift. */
export const MINIMIZE_BUTTON_INSET = "top-2.5 right-2.5";

/** Minimize affordance shared by the blocking choice dialog surfaces (the
 *  `PendingChoicePrompt` banner and the library-pick modal — issue #315).
 *  Collapses the dialog to the board indicator; a pure view toggle that
 *  leaves the Pending Choice and its buffered selection untouched. */
export default function MinimizeChoiceButton({
    className = "",
}: {
    className?: string;
}) {
    const { minimize } = useMinimizedChoice();

    // Icon-only: its `C` keycap rides in the tooltip (issue #9833) — the
    // same declaration `usePromptCollapseHotkey` matches.
    return (
        <ControlTooltip
            label="Minimize"
            hotkey={HOTKEYS.collapsePrompt}
            trigger={
                <Button
                    variant="ghost"
                    size="icon-small"
                    type="button"
                    onClick={(e) => {
                        // The banner host is a drag handle (`cursor-move`); don't let
                        // the click start a drag.
                        e.stopPropagation();
                        minimize();
                    }}
                    onPointerDown={(e) => e.stopPropagation()}
                    aria-label="Minimize choice dialog"
                    className={className}
                >
                    <Minus className="h-4 w-4" />
                </Button>
            }
        />
    );
}
