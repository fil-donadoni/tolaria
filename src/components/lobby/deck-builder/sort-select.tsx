import { SORT_OPTIONS, type SortDirection, type SortKey } from "./cardSort";
import { Button } from "~/components/ui/button";
import { ArrowDown, ArrowUp } from "lucide-react";
import SelectField from "~/components/ui/select-field";
import { ControlTooltip } from "~/components/ui/control-tooltip";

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
            <SelectField<SortKey>
                value={value}
                onValueChange={onChange}
                options={SORT_OPTIONS}
                className="w-auto"
                aria-label="Sort cards"
            />
            <ControlTooltip
                label={direction === "asc" ? "Ascending" : "Descending"}
                trigger={
                    <Button
                        variant="secondary"
                        size="icon-regular"
                        type="button"
                        onClick={() =>
                            onDirectionChange(
                                direction === "asc" ? "desc" : "asc"
                            )
                        }
                        aria-label={
                            direction === "asc"
                                ? "Sort ascending, click to sort descending"
                                : "Sort descending, click to sort ascending"
                        }
                    >
                        {direction === "asc" ? (
                            <ArrowUp aria-hidden />
                        ) : (
                            <ArrowDown aria-hidden />
                        )}
                    </Button>
                }
            />
        </label>
    );
}
