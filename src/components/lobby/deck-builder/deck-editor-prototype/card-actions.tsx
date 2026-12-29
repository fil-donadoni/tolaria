// PROTOTYPE — everything you can do to one card, beside its picture.
import { useMemo } from "react";
import { FORMAT_RULES } from "@convex/formats";
import { Button } from "~/components/ui/button";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import { useSearchIndex } from "~/lib/searchIndex";
import PrintingPicker from "../printing-picker";
import CopyControl from "./copy-control";
import type { ProtoEditor } from "./use-proto-editor";

export default function CardActions({
    editor,
    row,
}: {
    editor: ProtoEditor;
    row: DeckRow;
}) {
    const { rows } = useSearchIndex();
    const entry = useMemo(
        () => rows?.find((r) => r.name === row.name),
        [rows, row.name]
    );
    const { main, side } = editor.copies(row.name);
    const owned = main + side > 0;
    return (
        <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-3">
                <CopyControl
                    editor={editor}
                    row={row}
                    zone="main"
                    label="Main"
                />
                <CopyControl
                    editor={editor}
                    row={row}
                    zone="side"
                    label="Side"
                />
            </div>
            {owned && (
                <div className="grid grid-cols-2 gap-2">
                    {entry && (
                        <PrintingPicker
                            cardName={row.name}
                            cardId={entry.cardId}
                            basePrintings={entry.prints}
                            allowedSets={
                                FORMAT_RULES[editor.format].allowedSets
                            }
                            selected={
                                entry.prints.find(
                                    (p) => p.printId === row.cardId
                                ) ?? entry.prints[0]
                            }
                            everywhere={
                                editor.anyPrinting
                                    ? editor.chosen(row.name)?.printId ===
                                      row.cardId
                                    : undefined
                            }
                            onSelect={(p, everywhere) => {
                                editor.reprint(row, p.printId);
                                // Unticked: this deck only, an older preference stays.
                                if (everywhere) editor.prefer(row.name, p);
                            }}
                            renderTrigger={(open) => (
                                <Button variant="ghost" onClick={open}>
                                    Change printing
                                </Button>
                            )}
                        />
                    )}
                    <Button
                        variant="ghost"
                        disabled={editor.art === row.cardId}
                        onClick={() => editor.setArt(row.cardId)}
                    >
                        {editor.art === row.cardId
                            ? "Deck art"
                            : "Use as deck art"}
                    </Button>
                </div>
            )}
        </div>
    );
}
