import { Plus } from "lucide-react";
import PileCardButton from "~/components/cards/pile-card-button";
import { Button } from "~/components/ui/button";
import type { CardIndexEntry } from "../useCardSearch";
import CopyControl from "./copy-control";
import RowStepper from "./row-stepper";
import type { DeckEditor } from "./useDeckEditor";
import type { EditorView } from "./useEditorView";

/** A search result that knows the deck: its copies, ⇄ − n + on it. The mouse
 *  zooms it in place of the pile's lift. */
export default function ResultTile({
    entry,
    editor,
    view,
}: {
    entry: CardIndexEntry;
    editor: DeckEditor;
    view: EditorView;
}) {
    const { reader, drag } = view;
    const row = editor.resultRowOf(entry);
    const { main, side } = editor.copies(row.cardId);
    const illegal = editor.illegal(row.name);
    // On Tabletop no rule is enforced: every printed card can be played.
    if (entry.available === false && editor.format !== "manual")
        return (
            <div className="relative self-start">
                <PileCardButton
                    disabled
                    cardId={row.cardId}
                    name={row.name}
                    count={0}
                    badge={null}
                    className="opacity-40 grayscale group-hover/tile:translate-y-0"
                    aria-label={`${entry.name}, not available yet`}
                />
                <span
                    aria-hidden
                    className="absolute inset-x-0 bottom-2 text-center type-secondary font-bold text-white"
                >
                    Unavailable
                </span>
            </div>
        );
    const add = () => editor.add(row, "main");
    const remove = () => editor.remove(row.cardId, "main");
    return (
        <div className="flex flex-col gap-1.5">
            <div className="group/edit relative origin-center transition-[scale] duration-(--motion-base) ease-(--motion-ease-standard) hover:z-20 hover:scale-120">
                <PileCardButton
                    {...reader.cardProps(row)}
                    {...drag.source(row, "search")}
                    current={reader.current?.cardId === row.cardId}
                    cardId={row.cardId}
                    name={row.name}
                    count={main + side}
                    badge={
                        main + side === 0
                            ? null
                            : illegal
                              ? "reduced"
                              : "gained"
                    }
                    illegal={illegal}
                    className="group-hover/tile:translate-y-0"
                    aria-label={`${entry.name}, ${main} in the maindeck, ${side} in the sideboard${illegal ? ", not legal" : ""}`}
                />
                <RowStepper
                    name={row.name}
                    count={main}
                    elsewhere={side}
                    zone="main"
                    shape="tile"
                    onAdd={add}
                    onRemove={remove}
                    onMove={() =>
                        editor.move(row.cardId, main > 0 ? "main" : "side")
                    }
                />
            </div>
            <div className="hidden pointer-coarse:grid">
                {main > 0 ? (
                    <CopyControl
                        name={row.name}
                        count={main}
                        onAdd={add}
                        onRemove={remove}
                    />
                ) : (
                    <Button
                        variant="secondary"
                        className="w-full"
                        aria-label={`Add one ${entry.name}`}
                        onClick={add}
                    >
                        <Plus aria-hidden />
                        Add
                    </Button>
                )}
            </div>
        </div>
    );
}
