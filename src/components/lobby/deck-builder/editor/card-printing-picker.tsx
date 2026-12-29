import { useMemo } from "react";
import type { CardPrinting } from "@convex/cards/catalogue";
import { Button } from "~/components/ui/button";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { useScryfallEditions } from "~/lib/scryfallApi";
import { useSearchIndex } from "~/lib/searchIndex";
import PrintingPicker from "../printing-picker";
import type { DeckEditor } from "./useDeckEditor";

/** "Change printing" of a card in the deck, for this deck or, ticked, for the
 *  whole game (issue #15196). */
export default function CardPrintingPicker({
    editor,
    row,
    onChanged,
}: {
    editor: DeckEditor;
    row: DeckRow;
    /** The card is another row now. */
    onChanged: (row: DeckRow) => void;
}) {
    const { rows, error } = useSearchIndex();
    const entry = useMemo(
        () => rows?.find((r) => r.name === row.name),
        [rows, row.name]
    );
    // Tabletop: a card the engine does not know has its printings on Scryfall.
    const { editions, load } = useScryfallEditions(entry ? null : row.name);
    const base = useMemo<readonly CardPrinting[]>(
        () => entry?.prints ?? editions ?? [],
        [entry, editions]
    );
    if (!rows && !error) return null;
    const { prints } = editor;
    return (
        <PrintingPicker
            cardName={row.name}
            cardId={entry?.cardId ?? null}
            basePrintings={base}
            allowedSets={editor.allowedSets}
            selected={
                base.find((p) => p.printId === row.cardId) ?? {
                    printId: row.cardId,
                    setCode: "",
                }
            }
            // Ticked while this deck already shows the user's own printing.
            everywhere={
                prints.offersEverywhere
                    ? !row.printChosen &&
                      prints.preferred(row.name)?.printId === row.cardId
                    : undefined
            }
            onSelect={(printing, everywhere = false) => {
                editor.reprint([row.cardId], row.name, printing, everywhere);
                const next = { ...row, cardId: printing.printId };
                delete next.printChosen;
                onChanged(everywhere ? next : { ...next, printChosen: true });
            }}
            onOpen={load}
            renderTrigger={(open) => (
                <Button variant="ghost" onClick={open}>
                    Change printing
                </Button>
            )}
        />
    );
}
