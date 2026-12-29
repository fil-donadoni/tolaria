// PROTOTYPE — the results grid, and what it offers before anything is asked.
import { useRef, type CSSProperties } from "react";
import { Button } from "~/components/ui/button";
import EmptyState from "~/components/ui/empty-state";
import type { DeckCardReader } from "~/hooks/useDeckCardReader";
import { DEFAULT_FILTERS, type CardSearchFilters } from "../useCardSearch";
import { useGridWindow } from "../useGridWindow";
import ResultTile from "./result-tile";
import type { ProtoEditor } from "./use-proto-editor";

const STARTS: readonly {
    label: string;
    filters: Partial<CardSearchFilters>;
}[] = [
    { label: "One-drops", filters: { manaValues: [1] } },
    { label: "Creatures", filters: { types: ["Creature"] } },
    { label: "Instants", filters: { types: ["Instant"] } },
    { label: "Lands", filters: { types: ["Land"] } },
    { label: "Everything", filters: {} },
];

export default function Results({
    editor,
    reader,
    width,
}: {
    editor: ProtoEditor;
    reader: DeckCardReader;
    /** The narrowest a card may get, e.g. "9rem". */
    width: string;
}) {
    const { entries, idle, loading, error } = editor.search;
    const outer = useRef<HTMLDivElement | null>(null);
    const inner = useRef<HTMLDivElement | null>(null);
    const win = useGridWindow(entries.length, outer, inner, entries);
    if (idle)
        return (
            <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                <p className="type-body text-text">
                    {editor.colors.length > 0
                        ? "Start from what this deck can cast"
                        : "Start from a kind of card"}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                    {STARTS.map((s) => (
                        <Button
                            key={s.label}
                            variant="secondary"
                            onClick={() =>
                                editor.setFilters({
                                    ...DEFAULT_FILTERS,
                                    ...(editor.colors.length > 0
                                        ? editor.inColors
                                        : { hideUnavailable: true }),
                                    ...s.filters,
                                })
                            }
                        >
                            {s.label}
                        </Button>
                    ))}
                </div>
                <p className="type-secondary text-text-muted">
                    Or type: <kbd>goblin</kbd>, <kbd>t:instant</kbd>,{" "}
                    <kbd>c:rg</kbd>, <kbd>mv&lt;=2</kbd>
                </p>
            </div>
        );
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
                        "--w": width,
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
                        reader={reader}
                    />
                ))}
            </div>
        </div>
    );
}
