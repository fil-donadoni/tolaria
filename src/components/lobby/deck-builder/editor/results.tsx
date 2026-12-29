import { useRef, type CSSProperties } from "react";
import EmptyState from "~/components/ui/empty-state";
import { useGridWindow } from "../useGridWindow";
import ResultTile from "./result-tile";
import ResultsStart from "./results-start";
import type { DeckEditor } from "./useDeckEditor";
import type { EditorView } from "./useEditorView";

/** The narrowest a result may get. */
const CARD_WIDTH = "8rem";

/** The card search's results, only the rows on screen mounted. */
export default function Results({
    editor,
    view,
}: {
    editor: DeckEditor;
    view: EditorView;
}) {
    const { search } = editor;
    const { entries, idle, loading, error } = search;
    const outer = useRef<HTMLDivElement | null>(null);
    const inner = useRef<HTMLDivElement | null>(null);
    const win = useGridWindow(entries.length, outer, inner, entries);
    if (idle) return <ResultsStart search={search} />;
    if (entries.length === 0)
        return (
            <EmptyState
                className="py-10 text-center"
                message={
                    error
                        ? "Could not load the card search."
                        : loading
                          ? "Loading cards..."
                          : "No cards match these filters."
                }
            />
        );
    const measured = win.totalHeight > 0;
    return (
        <div
            ref={outer}
            className="relative"
            style={measured ? { height: win.totalHeight } : undefined}
        >
            <div
                ref={inner}
                className="grid w-full grid-cols-[repeat(auto-fill,minmax(min(var(--w),30%),1fr))] gap-x-4 gap-y-4 pr-px"
                style={
                    {
                        "--w": CARD_WIDTH,
                        ...(measured && {
                            position: "absolute",
                            top: win.offsetTop,
                        }),
                    } as CSSProperties
                }
            >
                {entries.slice(win.start, win.end).map((entry) => (
                    <ResultTile
                        key={entry.cardId}
                        entry={entry}
                        editor={editor}
                        view={view}
                    />
                ))}
            </div>
        </div>
    );
}
