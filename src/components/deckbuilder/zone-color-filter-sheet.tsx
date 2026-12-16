// surface-form: dialog
import type { Color } from "@convex/cards/types";
import { MANA_COLORS } from "@convex/gre/constants";
import { Sheet, SheetContent } from "~/components/ui/sheet";
import ManaSymbol from "~/components/cards/mana-symbol";
import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";

export interface ZoneColorFilterSheetProps {
    open: boolean;
    onClose: () => void;
    value: ReadonlySet<Color>;
    onToggle: (color: Color) => void;
    /** The zone's displayed name — names the sheet and its toggles. */
    zoneLabel: string;
}

/**
 * The Zone colour filter on coarse-pointer surfaces (issue #3678): the five
 * `ZoneColorFilterToggles` toggles at the 44px rung (ADR 0101 §2), held in a
 * sheet because five of them inline cost ~236px of header width. Toggling
 * applies live — the filter is momentary (ADR 0075), there is no confirm step.
 */
export default function ZoneColorFilterSheet({
    open,
    onClose,
    value,
    onToggle,
    zoneLabel,
}: ZoneColorFilterSheetProps) {
    return (
        <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
            <SheetContent
                side="bottom"
                title={`${zoneLabel} colour filter`}
                data-color-filter-sheet=""
            >
                <div className="flex items-center justify-center gap-2 px-3 py-3">
                    {MANA_COLORS.map((color) => {
                        const active = value.has(color);
                        return (
                            <Button
                                variant="ghost"
                                size="icon-large"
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
                                <ManaSymbol symbol={color} className="size-6" />
                            </Button>
                        );
                    })}
                </div>
            </SheetContent>
        </Sheet>
    );
}
