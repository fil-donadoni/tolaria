// surface-form: dialog
import { useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "~/components/ui/popover";
import { Badge } from "~/components/ui/badge";
import { Sheet, SheetContent } from "~/components/ui/sheet";
import { Button } from "~/components/ui/button";
import { useSurfaceClass } from "~/hooks/useSurfaceClass";

export interface DeckFiltersButtonProps {
    /** How many filters are applied — the badge, and `0` means no badge. */
    activeCount: number;
    /** Live result count for the sheet's footer CTA, or `null` when there is no
     *  count to promise.
     *
     *  `null` is the IDLE search (`useCardSearch`'s `idle`): with no filter
     *  applied the hook returns `entries: []` and `ResultsGrid` renders "Search
     *  or pick a filter to see cards", so closing the sheet shows no cards at
     *  all. A CTA reading "Show 0 cards" there is not a live count of anything —
     *  it is the first thing a phone user sees on opening Filters, and it is
     *  false: there are cards, none of them are being withheld by a filter.
     *  The null branch says what the results pane is actually about to say. */
    resultCount: number | null;
    /** The filter controls themselves. Laid out as a COLUMN by this component;
     *  the caller supplies the same nodes it used to hand to the header band. */
    children: ReactNode;
}

/**
 * The deckbuilder's Filters ENTRY POINT (issue #2585, PRD #2405 slice 6).
 *
 * The filter controls used to be a permanent second header row at every
 * viewport wider than a phone. They are now behind this one button, in one of
 * two shapes:
 *
 *  - **phone → bottom sheet**, with a footer CTA carrying the live result
 *    count. Closing IS applying: every control writes straight through to the
 *    URL-backed filter set as it is touched, so there is no draft state to
 *    commit and the CTA is a dismiss, not a submit. (A staged copy would be a
 *    second source of truth for the same filters — see `useFilterSearchParams`.)
 *  - **anything roomier → popover** anchored under the button. Esc and an
 *    outside tap close it; both come from the base-ui primitive.
 *
 * The split reads `useSurfaceClass()` rather than `useViewportMode()`, and the
 * honest account of what that buys TODAY (issue #2585 review finding 4) is: not
 * this component's behaviour. Only the `"phone"` branch is read here, and
 * `surface === "phone"` is currently IDENTICAL to `useViewportMode() !== "desktop"`
 * — the two phone queries are re-exported verbatim. So the shipped sheet/popover
 * split is exactly what reusing the old hook would have produced. What the new
 * hook adds is the `roomy-coarse` / `roomy-fine` seam, which nothing reads yet;
 * its intended first consumer is the deferred "zone toolbar collapses into the
 * bar" half of #2585 (`docs/findings/2585-deck-pane-60-percent-needs-the-pane-split.md`).
 * It is a capability ahead of its consumer, recorded as one.
 */
export default function DeckFiltersButton({
    activeCount,
    resultCount,
    children,
}: DeckFiltersButtonProps) {
    const surface = useSurfaceClass();
    const [sheetOpen, setSheetOpen] = useState(false);

    const label = (
        <>
            <SlidersHorizontal className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline short-viewport:hidden">
                Filters
            </span>
            {activeCount > 0 && (
                <Badge variant="count" data-filter-count="" className="ml-0.5">
                    {activeCount}
                </Badge>
            )}
        </>
    );

    const accessibleName =
        activeCount > 0 ? `Filters (${activeCount} applied)` : "Filters";

    const panel = <div className="flex flex-col gap-4">{children}</div>;

    if (surface === "phone") {
        return (
            <>
                <Button
                    type="button"
                    variant="secondary"
                    aria-label={accessibleName}
                    aria-haspopup="dialog"
                    aria-expanded={sheetOpen}
                    onClick={() => setSheetOpen(true)}
                    className="min-h-[var(--control-h)]"
                >
                    {label}
                </Button>
                <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
                    <SheetContent
                        side="bottom"
                        title="Filters"
                        data-filters-sheet=""
                        footer={
                            <div className="border-t border-[var(--hairline)] px-3 pt-2 pb-2">
                                <Button
                                    size="large"
                                    type="button"
                                    variant="primary"
                                    onClick={() => setSheetOpen(false)}
                                    className="w-full"
                                >
                                    {resultCount === null
                                        ? "Pick a filter to see cards"
                                        : `Show ${resultCount} ${
                                              resultCount === 1
                                                  ? "card"
                                                  : "cards"
                                          }`}
                                </Button>
                            </div>
                        }
                    >
                        <div className="px-3 py-2">{panel}</div>
                    </SheetContent>
                </Sheet>
            </>
        );
    }

    return (
        <Popover>
            <PopoverTrigger
                aria-label={accessibleName}
                render={
                    <Button
                        type="button"
                        variant="secondary"
                        className="min-h-[var(--control-h)]"
                    />
                }
            >
                {label}
            </PopoverTrigger>
            <PopoverContent
                data-filters-popover=""
                // The popup is a `role="dialog"`, and a dialog needs a name
                // (axe `aria-dialog-name`, measured on `deck-builder-filters`
                // at the three popover viewports, issue #4421) — the sheet
                // twin above carries its `title` as one already.
                aria-label="Filters"
                side="bottom"
                align="start"
                className="max-h-[70dvh] w-[min(28rem,calc(100vw-2rem))] overflow-y-auto text-sm"
            >
                {panel}
            </PopoverContent>
        </Popover>
    );
}
