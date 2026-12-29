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
    return (
        <div className="flex flex-col gap-1.5">
            <div className="group/edit relative origin-center transition-[scale] duration-(--motion-base) ease-(--motion-ease-standard) hover:z-20 hover:scale-120">
                <PileCardButton
                    {...reader.cardProps(row)}
                    current={reader.current?.cardId === row.cardId}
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
                    illegal={editor.illegal(row.name)}
                    // The zoom replaces the pile's lift.
                    className="group-hover/tile:translate-y-0"
                    draggable
                    onDragStart={() => editor.setDrag({ row, from: "search" })}
                    onDragEnd={() => editor.setDrag(null)}
                    aria-label={`${entry.name}, ${main} in the maindeck, ${side} in the sideboard`}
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
