import type { CardPrinting } from "@convex/cards/catalogue";
import { LAND_SUBTYPE_MANA } from "@convex/gre/constants";
import {
    basicLandDefinitionId,
    legalBasicLandPrintings,
    type BasicLandSubtype,
} from "~/components/deckbuilder/basicLands";
import ColorMark from "~/components/cards/color-mark";
import { Button } from "~/components/ui/button";
import type { DeckColorKey } from "~/lib/deck-page/deckPageTypes";
import PrintingPicker from "../printing-picker";
import CopyControl from "./copy-control";
import type { DeckEditor } from "./useDeckEditor";

/** One basic of the Basics menu: the deck's symbols of its colour, its art
 *  and its copies. */
export default function BasicLandRow({
    editor,
    subtype,
}: {
    editor: DeckEditor;
    subtype: BasicLandSubtype;
}) {
    const card = editor.basicOf(subtype);
    if (!card) return null;
    const color = LAND_SUBTYPE_MANA[subtype] as DeckColorKey;
    const pips = editor.model.mana.find((m) => m.color === color)?.pips;
    const base = legalBasicLandPrintings(subtype, [], editor.allowedSets);
    const { prints } = editor;
    const selected: CardPrinting = {
        printId: card.cardId,
        setCode: base.find((p) => p.printId === card.cardId)?.setCode ?? "",
    };
    return (
        <div className="flex items-center gap-2">
            <ColorMark color={color} />
            <PrintingPicker
                cardName={subtype}
                cardId={basicLandDefinitionId(subtype)}
                basePrintings={base}
                allowedSets={editor.allowedSets}
                selected={selected}
                everywhere={
                    prints.offersEverywhere
                        ? !card.printChosen &&
                          prints.preferred(subtype)?.printId === card.cardId
                        : undefined
                }
                onSelect={(printing, everywhere = false) =>
                    editor.reprintBasic(subtype, printing, everywhere)
                }
                renderTrigger={(open) => (
                    <Button
                        variant="ghost"
                        className="-mx-2 px-2"
                        aria-label={`Choose ${subtype} art`}
                        aria-haspopup="dialog"
                        onClick={open}
                    >
                        {subtype}
                    </Button>
                )}
            />
            <span className="mr-auto type-secondary text-text-muted">
                {pips ? `${pips} symbols` : ""}
            </span>
            <CopyControl
                name={subtype}
                count={editor.copiesNamed(subtype).main}
                onAdd={() => editor.add(card, "main")}
                onRemove={() => {
                    // Two arts of one basic: the last one added goes first.
                    const last = editor.deck.cards.findLast(
                        (c) => c.cardName === subtype
                    );
                    if (last) editor.remove(last.cardId, "main");
                }}
            />
        </div>
    );
}
