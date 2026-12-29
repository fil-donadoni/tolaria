import { Checkbox } from "~/components/ui/checkbox";
import CubeFilter from "../cube-filter";
import DeckBanlistPanel from "../deck-banlist-panel";
import ManaValueFilter from "../mana-value-filter";
import SetFilter from "../set-filter";
import SortSelect from "../sort-select";
import TypeFilter from "../type-filter";
import type { CardSearchFilters } from "../useCardSearch";
import SearchColorFilter from "./search-color-filter";
import type { DeckEditor } from "./useDeckEditor";

const flip = <T,>(list: readonly T[], v: T) =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v];

/** What narrows the card search, all in the open. */
export default function SearchFilters({ editor }: { editor: DeckEditor }) {
    const { search, format, setFormat, fullCatalogue } = editor;
    const f = search.filters;
    const set = (patch: Partial<CardSearchFilters>) =>
        search.setFilters({ ...f, ...patch });
    const manual = format === "manual";
    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <SearchColorFilter search={search} set={set} />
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
            {/* A cube is a pool of its own: it needs a Freeform deck, or one
                whose Format can still become it. */}
            <CubeFilter
                value={f.cube}
                onChange={editor.setCube}
                disabled={setFormat === null && format !== "freeform"}
            />
            <DeckBanlistPanel format={format} />
            {fullCatalogue?.rows && (
                <label className="flex cursor-pointer items-center gap-2 type-body text-text select-none">
                    <Checkbox
                        checked={manual ? f.showTokens : f.hideUnavailable}
                        onCheckedChange={(on) =>
                            set(
                                manual
                                    ? { showTokens: on }
                                    : { hideUnavailable: on }
                            )
                        }
                    />
                    {manual ? "Tokens" : "Hide unavailable"}
                </label>
            )}
        </div>
    );
}
