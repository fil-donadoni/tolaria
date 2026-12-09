import { Button } from "~/components/ui/button";
import { X } from "lucide-react";
import { ControlTooltip } from "~/components/ui/control-tooltip";
export interface ZoneFilterChipProps {
    /** From `zoneFilterSummary` — the caller only renders this chip while
     *  `isZoneFilterActive` is true, so `summary` is never empty in
     *  practice. */
    summary: string;
    onClear: () => void;
    /** The zone's displayed name — see `ZoneGroupingSelect`'s identical
     *  parameter. */
    zoneLabel: string;
}

/**
 * The "an obvious clearable chip shows what is filtered" guarantee (issue
 * #1625 AC, ADR 0075 § "Filter is momentary"). Hiding is dangerous in an
 * editor, so a filtered Zone never leaves the player to rediscover the
 * Grouping/Ordering row to find out why cards vanished — this chip names the
 * filter and clears it in one click.
 */
export default function ZoneFilterChip({
    summary,
    onClear,
    zoneLabel,
}: ZoneFilterChipProps) {
    return (
        <ControlTooltip
            label={`Clear filter: ${summary}`}
            trigger={
                <Button
                    variant="ghost"
                    size="small"
                    type="button"
                    onClick={onClear}
                    className="filter-chip-active gap-1 text-text"
                    aria-label={`Clear ${zoneLabel} filter: ${summary}`}
                >
                    <span>{summary}</span>
                    <X aria-hidden="true" className="size-3" />
                </Button>
            }
        />
    );
}
