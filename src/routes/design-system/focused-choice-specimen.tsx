import type { ReactNode } from "react";
import { Button } from "~/components/ui/button";
import {
    MinimizedChoiceContext,
    useMinimizedChoiceState,
} from "~/hooks/useMinimizedChoice";
import { usePromptCollapseHotkey } from "~/hooks/usePromptCollapseHotkey";
import { HOTKEYS } from "~/lib/hotkeys";

/** A Focused Choice, collapsible as on the board. There the way back is the
 *  controller's primary button; here, with no controller, the same label
 *  stands in for it. The section passes the mount in as `children`: only the
 *  section imports a row's mount. */
export default function FocusedChoiceSpecimen({
    children,
}: {
    children: ReactNode;
}) {
    const minimized = useMinimizedChoiceState(undefined);
    const { isMinimized, minimize, restore } = minimized;
    usePromptCollapseHotkey(isMinimized ? restore : minimize);
    return (
        <MinimizedChoiceContext value={minimized}>
            {(isMinimized || minimized.localCollapse) && (
                <Button
                    type="button"
                    variant="pending"
                    size="large"
                    keycap={HOTKEYS.collapsePrompt}
                    onClick={() => {
                        restore();
                        minimized.localCollapse?.restore();
                    }}
                >
                    Back to the choice
                </Button>
            )}
            {children}
        </MinimizedChoiceContext>
    );
}
