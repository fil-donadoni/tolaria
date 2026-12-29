// surface-form: dialog
import { Sheet, SheetContent, SheetTitle } from "~/components/ui/sheet";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { DeckFocus, DeckRow } from "~/lib/deck-page/deckPageTypes";
import DeckFocusList from "./deck-focus-list";

/** The picked cards in a bottom sheet, where the page has no preview column
 *  to list them under. */
export default function DeckFocusSheet({
    focus,
    rows,
    reader,
    onClose,
}: {
    /** `null` closes the sheet. */
    focus: DeckFocus | null;
    rows: readonly DeckRow[];
    reader: DeckCardReader;
    onClose: () => void;
}) {
    return (
        <Sheet
            open={focus !== null}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
        >
            <SheetContent side="bottom">
                <SheetTitle className="px-4">{focus?.title}</SheetTitle>
                <div className="overflow-y-auto px-2 pb-4">
                    {focus && (
                        <DeckFocusList
                            focus={focus}
                            rows={rows}
                            reader={reader}
                        />
                    )}
                </div>
            </SheetContent>
        </Sheet>
    );
}
