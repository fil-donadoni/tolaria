import ColorMark from "~/components/cards/color-mark";
import { Button } from "~/components/ui/button";
import SegmentedControl from "~/components/ui/segmented-control";
import { DECK_COLOR_NAME } from "~/lib/deck-page/deckPageLabels";
import type { CardSearchFilters, ColorMode } from "../useCardSearch";
import type { EditorSearch } from "./useEditorSearch";

const COLORS = ["W", "U", "B", "R", "G"] as const;
const MODES: readonly { value: ColorMode; label: string }[] = [
    { value: "include-any", label: "Any" },
    { value: "include-all", label: "All" },
    { value: "at-most", label: "Only" },
];
const chip = (on: boolean) =>
    on ? "filter-chip-active" : "filter-chip-inactive";

/** The colours, and in one press those the deck already asks for. */
export default function SearchColorFilter({
    search,
    set,
}: {
    search: EditorSearch;
    set: (patch: Partial<CardSearchFilters>) => void;
}) {
    const { filters, inColors } = search;
    const { colors, includeColorless, colorMode } = filters;
    const deckColors = inColors.colors ?? [];
    const inDeck =
        deckColors.length > 0 &&
        colorMode === "at-most" &&
        includeColorless &&
        [...colors].sort().join() === [...deckColors].sort().join();
    const pip = (
        color: "C" | (typeof COLORS)[number],
        on: boolean,
        press: () => void
    ) => (
        <Button
            key={color}
            variant="ghost"
            size="icon-regular"
            aria-pressed={on}
            aria-label={DECK_COLOR_NAME[color]}
            className={chip(on)}
            onClick={press}
        >
            <ColorMark color={color} size={18} />
        </Button>
    );
    return (
        <>
            <div className="flex items-center gap-1">
                {COLORS.map((c) => {
                    const on = colors.includes(c);
                    const next = on
                        ? colors.filter((x) => x !== c)
                        : [...colors, c];
                    return pip(c, on, () => set({ colors: next }));
                })}
                {pip("C", includeColorless, () =>
                    set({ includeColorless: !includeColorless })
                )}
            </div>
            {deckColors.length > 0 && (
                <Button
                    variant="ghost"
                    aria-pressed={inDeck}
                    className={chip(inDeck)}
                    onClick={() =>
                        set(
                            inDeck
                                ? {
                                      colors: [],
                                      includeColorless: false,
                                      colorMode: "include-any",
                                  }
                                : inColors
                        )
                    }
                >
                    Deck colours
                </Button>
            )}
            {colors.length > 0 && !inDeck && (
                <SegmentedControl
                    options={MODES}
                    value={colorMode}
                    onChange={(next) => set({ colorMode: next })}
                    ariaLabel="Color match mode"
                />
            )}
        </>
    );
}
