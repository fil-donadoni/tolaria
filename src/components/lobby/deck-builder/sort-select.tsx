import { SORT_OPTIONS, type SortDirection, type SortKey } from "./cardSort";
import { Button } from "~/components/ui/button";
import { ArrowDown, ArrowUp } from "lucide-react";

interface SortSelectProps {
    /** Current sort key. */
    value: SortKey;
    onChange: (sort: SortKey) => void;
    /** Current sort direction. */
    direction: SortDirection;
    onDirectionChange: (direction: SortDirection) => void;
}

/**
 * Result ordering controls (single-select + direction toggle) for the
 * deck-builder card search. Orders the matched cards by mana value (default),
 * name, set, or colour — the colour ordering follows WUBRG combinatorial
 * order with lands last (see `cardSort.ts`) — in either ascending (default)
 * or descending direction. Purely a view concern: it never changes which
 * cards match.
 */
export default function SortSelect({
    value,
    onChange,
    direction,
    onDirectionChange,
}: SortSelectProps) {
    return (
        <label className="flex items-center gap-2 text-sm">
            <span className="type-label text-text-muted">Sort</span>
            <select
                value={value}
                onChange={(e) => onChange(e.target.value as SortKey)}
                className="input-field px-2 py-1"
                aria-label="Sort cards"
            >
                {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                        {opt.label}
                    </option>
                ))}
            </select>
            <Button
                variant="secondary"
                size="icon-regular"
                type="button"
                onClick={() =>
                    onDirectionChange(direction === "asc" ? "desc" : "asc")
                }
                aria-label={
                    direction === "asc"
                        ? "Sort ascending, click to sort descending"
                        : "Sort descending, click to sort ascending"
                }
                title={direction === "asc" ? "Ascending" : "Descending"}
            >
                {direction === "asc" ? (
                    <ArrowUp aria-hidden />
                ) : (
                    <ArrowDown aria-hidden />
                )}
            </Button>
        </label>
    );
}
