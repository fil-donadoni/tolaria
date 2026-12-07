import type { Color } from "@convex/cards/types";
import { MANA_COLORS } from "@convex/gre/constants";
import { cn } from "~/lib/utils";
import ManaSymbol from "~/components/cards/mana-symbol";
import { Button } from "~/components/ui/button";

export interface ZoneColorFilterTogglesProps {
    value: ReadonlySet<Color>;
    onToggle: (color: Color) => void;
    /** The zone's displayed name — see `ZoneGroupingSelect`'s identical
     *  parameter. */
    zoneLabel: string;
}

/**
 * Per-Zone WUBRG + colourless toggle row (PRD #1617, issue #1625, ADR 0075 §
 * "Filter is momentary"). The colour axis of the Zone build-time filter,
 * combined with {@link ZoneCreatureFilterSelect} by AND. An empty selection
 * means "no colour filter" — every toggle off is not the same as "match
 * nothing".
 */
export default function ZoneColorFilterToggles({
    value,
    onToggle,
    zoneLabel,
}: ZoneColorFilterTogglesProps) {
    return (
        <div
            className="flex items-center gap-0.5"
            role="group"
            aria-label={`${zoneLabel} colour filter`}
        >
            {MANA_COLORS.map((color) => {
                const active = value.has(color);
                return (
                    <Button
                        variant="ghost"
                        size="icon-small"
                        key={color}
                        type="button"
                        onClick={() => onToggle(color)}
                        className={cn(
                            "text-text",
                            active
                                ? "filter-chip-active"
                                : "filter-chip-inactive"
                        )}
                        aria-pressed={active}
                        aria-label={`${zoneLabel} colour ${color}`}
                    >
                        <ManaSymbol symbol={color} className="size-4" />
                    </Button>
                );
            })}
        </div>
    );
}
