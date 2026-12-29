import { Keycap } from "~/components/ui/keycap";
import { HOTKEYS } from "~/lib/hotkeys";

/** What the keyboard does to the selected card. */
export default function SelectedCardKeys() {
    return (
        <span className="flex items-center gap-1 type-secondary text-text-muted max-xl:hidden pointer-coarse:hidden">
            Selected card:
            <Keycap hotkey={HOTKEYS.deckAddCopy} />
            <Keycap hotkey={HOTKEYS.deckRemoveCopy} />
            copies,
            <Keycap hotkey={HOTKEYS.deckMoveCopy} />
            sideboard
        </span>
    );
}
