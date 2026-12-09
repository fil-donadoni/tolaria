// The header's card search entry (issue #12184): an icon-only button after the
// Admin menu that opens the shared overlay. Its tooltip is the only visible
// label, so it opens at once and names the hotkey.
import { Search } from "lucide-react";
import { Button } from "~/components/ui/button";
import { ControlTooltip } from "~/components/ui/control-tooltip";
import { HOTKEYS } from "~/lib/hotkeys";
import { useCardSearchControls } from "./card-search-context";

export default function AppHeaderSearchButton() {
    const { request } = useCardSearchControls();
    return (
        <ControlTooltip
            label="Search cards"
            hotkey={HOTKEYS.searchCards}
            side="bottom"
            trigger={
                <Button
                    type="button"
                    variant="ghost"
                    size="icon-large"
                    aria-label="Search cards"
                    onClick={request}
                >
                    <Search aria-hidden="true" />
                </Button>
            }
        />
    );
}
