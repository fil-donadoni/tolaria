import SelectField from "~/components/ui/select-field";
import { Button } from "~/components/ui/button";
import type { DeckRow } from "~/lib/deck-page/deckPageTypes";
import CardPrintingPicker from "./card-printing-picker";
import CopyControl from "./copy-control";
import type { DeckEditor } from "./useDeckEditor";

/** Everything you can do to one card, beside its picture. */
export default function CardActions({
    editor,
    row,
    onReprinted,
}: {
    editor: DeckEditor;
    row: DeckRow;
    onReprinted: (row: DeckRow) => void;
}) {
    const { main, side } = editor.copies(row.cardId);
    const isArt = editor.art === row.cardId;
    const { columns } = editor;
    const own = columns?.own.manualColumns ?? [];
    return (
        <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-3">
                <CopyControl
                    name={row.name}
                    count={main}
                    label="Main"
                    onAdd={() => editor.add(row, "main")}
                    onRemove={() => editor.remove(row.cardId, "main")}
                />
                <CopyControl
                    name={row.name}
                    count={side}
                    label="Side"
                    onAdd={() => editor.add(row, "side")}
                    onRemove={() => editor.remove(row.cardId, "side")}
                />
            </div>
            {main + side > 0 && (
                <div className="grid grid-cols-2 gap-2">
                    <CardPrintingPicker
                        key={row.cardId}
                        editor={editor}
                        row={row}
                        onChanged={onReprinted}
                    />
                    {main > 0 && (
                        <Button
                            variant="ghost"
                            disabled={isArt}
                            onClick={() => editor.setArt(row.cardId)}
                        >
                            {isArt ? "Deck art" : "Use as deck art"}
                        </Button>
                    )}
                </div>
            )}
            {columns && main > 0 && own.length > 0 && (
                <label className="flex items-center justify-between gap-3 type-body text-text">
                    Column
                    <SelectField
                        aria-label={`Column of ${row.name}`}
                        value={columns.own.pins[row.cardId]?.custom ?? ""}
                        onValueChange={(id) =>
                            id
                                ? columns.place(row.cardId, id, false)
                                : columns.unpin(row.cardId)
                        }
                        options={[
                            { value: "", label: "By group" },
                            ...own.map((c) => ({
                                value: c.id,
                                label: c.label,
                            })),
                        ]}
                        className="w-auto"
                    />
                </label>
            )}
        </div>
    );
}
