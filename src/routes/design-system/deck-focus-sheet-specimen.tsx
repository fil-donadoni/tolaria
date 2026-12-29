// The deck page's "picked cards" sheet, mounted from fixture rows (issue
// #15161). It opens only below the preview column's width, so no walk of the
// deck page photographs it at every viewport.
import DeckFocusSheet from "~/components/lobby/deck-page/deck-focus-sheet";
import { useDeckCardReader } from "~/hooks/useDeckCardReader";
import { focusOn } from "~/lib/deck-page/deckFocus";
import { buildDeckPageModel } from "~/lib/deck-page/deckPageModel";
import { registryDeckCardShape } from "~/lib/deckCardShape";
import { SPECIMEN_MAINDECK } from "./sideboarding-fixture-deck";

const { spells } = buildDeckPageModel(
    SPECIMEN_MAINDECK,
    [],
    registryDeckCardShape
);

export default function DeckFocusSheetSpecimen({
    onClose,
}: {
    onClose: () => void;
}) {
    const reader = useDeckCardReader({ order: spells, column: true });
    return (
        <DeckFocusSheet
            focus={focusOn("Spells", spells)}
            rows={spells}
            reader={reader}
            onClose={onClose}
        />
    );
}
