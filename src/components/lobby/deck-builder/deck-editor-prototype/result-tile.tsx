// PROTOTYPE — a search result that knows the deck: copies on it, − n + on it.
import { Plus } from "lucide-react";
import PileCardButton from "~/components/cards/pile-card-button";
import { Button } from "~/components/ui/button";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import type { CardIndexEntry } from "../useCardSearch";
import CopyControl from "./copy-control";
import RowStepper from "./row-stepper";
import type { ProtoEditor } from "./use-proto-editor";

export default function ResultTile({
    entry,
    editor,
    reader,
}: {
    entry: CardIndexEntry;
    editor: ProtoEditor;
    reader: DeckCardReader;
}) {
    const row = editor.rowOf(entry);
    const { main, side } = editor.copies(entry.name);
    const props = reader.cardProps(row);
    return (
        <div className="flex flex-col gap-1.5">
            <div className="group/edit relative">
                <PileCardButton
                    {...props}
                    // Mouse and keyboard add; a finger looks (the button adds).
                    onClick={(e) => {
                        const how = (e.nativeEvent as PointerEvent).pointerType;
                        if (how === "touch") props.onClick(e);
                        else editor.add(row, "main");
                    }}
                    cardId={row.cardId}
                    name={row.name}
                    count={main + side}
                    badge={
                        main + side === 0
                            ? null
                            : editor.illegal(row.name)
                              ? "reduced"
                              : "gained"
                    }
                    draggable
                    onDragStart={() => editor.setDrag({ row, from: "search" })}
                    onDragEnd={() => editor.setDrag(null)}
                    aria-label={`Add ${entry.name}, ${main} in the maindeck, ${side} in the sideboard`}
                />
                <RowStepper
                    editor={editor}
                    row={row}
                    zone="main"
                    shape="tile"
                />
            </div>
            <div className="hidden pointer-coarse:grid">
                {main > 0 ? (
                    <CopyControl editor={editor} row={row} zone="main" />
                ) : (
                    <Button
                        variant="secondary"
                        className="w-full"
                        aria-label={`Add one ${entry.name}`}
                        onClick={() => editor.add(row, "main")}
                    >
                        <Plus aria-hidden />
                        Add
                    </Button>
                )}
            </div>
        </div>
    );
}
