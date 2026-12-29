// PROTOTYPE — the filters in the open: colours, mana value, type, set, order.
import ColorMark from "~/components/cards/color-mark";
import { Button } from "~/components/ui/button";
import SegmentedControl from "~/components/ui/segmented-control";
import type { DeckColorKey } from "~/lib/deck-page/deckPageTypes";
import { DECK_COLOR_NAME } from "~/lib/deck-page/deckPageLabels";
import { cn } from "~/lib/utils";
import ManaValueFilter from "../mana-value-filter";
import SetFilter from "../set-filter";
import SortSelect from "../sort-select";
import TypeFilter from "../type-filter";
import type { CardSearchFilters, ColorMode } from "../useCardSearch";
import type { ProtoEditor } from "./use-proto-editor";

const MODES: readonly { value: ColorMode; label: string }[] = [
    { value: "include-any", label: "Any" },
    { value: "include-all", label: "All" },
    { value: "at-most", label: "Only" },
];
const COLORS = ["W", "U", "B", "R", "G", "C"] as const;
const flip = <T,>(list: readonly T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

export default function SearchFilters({
    editor,
    className,
}: {
    editor: ProtoEditor;
    className?: string;
}) {
    const f = editor.filters;
    const set = (patch: Partial<CardSearchFilters>) =>
        editor.setFilters({ ...f, ...patch });
    const inDeck =
        editor.colors.length > 0 &&
        f.colorMode === "at-most" &&
        f.includeColorless &&
        [...f.colors].sort().join() === [...editor.colors].sort().join();
    return (
        <div
            className={cn(
                "flex flex-wrap items-center gap-x-4 gap-y-2",
                className
            )}
        >
            <div className="flex items-center gap-1">
                {COLORS.map((c) => {
                    const on =
                        c === "C" ? f.includeColorless : f.colors.includes(c);
                    return (
                        <Button
                            key={c}
                            variant="ghost"
                            size="icon-regular"
                            aria-pressed={on}
                            aria-label={DECK_COLOR_NAME[c as DeckColorKey]}
                            className={
                                on
                                    ? "filter-chip-active"
                                    : "filter-chip-inactive"
                            }
                            onClick={() =>
                                c === "C"
                                    ? set({ includeColorless: !on })
                                    : set({ colors: flip(f.colors, c) })
                            }
                        >
                            <ColorMark color={c} size={18} />
                        </Button>
                    );
                })}
            </div>
            {editor.colors.length > 0 && (
                <Button
                    variant="ghost"
                    aria-pressed={inDeck}
                    className={
                        inDeck ? "filter-chip-active" : "filter-chip-inactive"
                    }
                    onClick={() =>
                        set(
                            inDeck
                                ? {
                                      colors: [],
                                      includeColorless: false,
                                      colorMode: "include-any",
                                  }
                                : editor.inColors
                        )
                    }
                >
                    Deck colours
                </Button>
            )}
            {f.colors.length > 0 && !inDeck && (
                <SegmentedControl
                    options={MODES}
                    value={f.colorMode}
                    onChange={(colorMode) => set({ colorMode })}
                    ariaLabel="Color match mode"
                />
            )}
            <div className="[&>div]:flex-wrap">
                <ManaValueFilter
                    selected={f.manaValues}
                    onToggle={(v) => set({ manaValues: flip(f.manaValues, v) })}
                />
            </div>
            <div className="grid min-w-72 flex-1 grid-cols-2 gap-2 [&_[data-slot=popover-trigger]]:w-full [&_[data-slot=popover-trigger]]:min-w-0 [&>div>div]:flex-wrap">
                <TypeFilter
                    selected={f.types}
                    onToggle={(t) => set({ types: flip(f.types, t) })}
                    mode={f.typeMode}
                    onChangeMode={(typeMode) => set({ typeMode })}
                />
                <SetFilter
                    selected={f.sets}
                    onToggle={(s) => set({ sets: flip(f.sets, s) })}
                    mode={f.setMode}
                    onChangeMode={(setMode) => set({ setMode })}
                />
            </div>
            <SortSelect
                value={f.sort}
                onChange={(sort) => set({ sort })}
                direction={f.sortDirection}
                onDirectionChange={(sortDirection) => set({ sortDirection })}
            />
        </div>
    );
}
