import { Button } from "~/components/ui/button";
import { Menu } from "lucide-react";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { HOTKEYS } from "~/lib/hotkeys";

/** The pod's game-menu button — icon-only, so its Escape keycap rides in its
 *  tooltip (issue #9833). */
export default function PauseMenuButton({ onOpen }: { onOpen: () => void }) {
    return (
        <ControlTooltip
            label="Game menu"
            hotkey={HOTKEYS.pauseMenu}
            trigger={
                <Button
                    variant="secondary"
                    size="icon-regular"
                    onClick={onOpen}
                    aria-label="Open game menu"
                >
                    <Menu className="w-4 h-4" />
                </Button>
            }
        />
    );
}
