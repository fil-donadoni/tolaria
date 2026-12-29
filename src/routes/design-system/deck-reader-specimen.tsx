import type { ReactNode } from "react";
import {
    useDeckCardReader,
    type DeckCardReader,
} from "~/hooks/useDeckCardReader";
import { buildDeckPageModel } from "~/lib/deck-page/deckPageModel";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { registryDeckCardShape } from "~/lib/deckCardShape";
import { SPECIMEN_MAINDECK } from "./sideboarding-fixture-deck";

const { spells } = buildDeckPageModel(
    SPECIMEN_MAINDECK,
    [],
    registryDeckCardShape
);

/** A fixture deck's rows and the reader the deck page's pieces need (issue
 *  #15161). The section passes the mount in as `children`: only the section
 *  imports a row's mount. */
export default function DeckReaderSpecimen({
    children,
}: {
    children: (rows: readonly DeckRow[], reader: DeckCardReader) => ReactNode;
}) {
    return children(spells, useDeckCardReader({ order: spells, column: true }));
}
