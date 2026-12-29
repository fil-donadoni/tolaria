import { ArrowRightLeft, Minus, Plus } from "lucide-react";
import { Button } from "~/components/ui/button";
import type { DeckZone } from "~/lib/deck-page/deckPageTypes";
import { cn } from "~/lib/utils";

const PRESS =
    "size-[max(2.25rem,var(--touch-min))] rounded-full [&_svg]:size-6";
const PLATE =
    "bg-white/12 text-parchment hover:bg-accent hover:text-surface-base";

/**
 * ⇄ − n + over a card, in place of its ×N badge while it is pointed at (issue
 * #15196): as tall as the strip a pile leaves visible, so the rest of the
 * strip still selects the card. "+" keeps its place from no copy to many, so
 * it can be pressed again and again. A card with copies only in the other zone
 * keeps ⇄, to bring one back. Touch has the card sheet instead.
 */
export default function RowStepper({
    name,
    count,
    elsewhere = 0,
    zone,
    shape,
    onAdd,
    onRemove,
    onMove,
}: {
    name: string;
    /** Copies in `zone`. */
    count: number;
    /** Copies in the other zone, where the stepper stands for both. */
    elsewhere?: number;
    zone: DeckZone;
    shape: "tile" | "row";
    onAdd: () => void;
    onRemove: () => void;
    /** One copy to the other zone, or back from it when `zone` has none. */
    onMove: () => void;
}) {
    const inMain = zone === "main" ? count > 0 : count === 0;
    return (
        <span
            className={cn(
                "pointer-events-none absolute top-0 z-10 flex h-9 items-center rounded-full bg-surface-elevated text-parchment opacity-0 shadow-raised ring-1 ring-border-strong transition-opacity duration-(--motion-base) ring-inset group-focus-within/edit:pointer-events-auto group-focus-within/edit:opacity-100 group-hover/edit:pointer-events-auto group-hover/edit:opacity-100 pointer-coarse:hidden",
                count + elsewhere === 0 &&
                    "pointer-events-auto bg-accent opacity-100 ring-accent",
                shape === "tile" ? "-right-2.5" : "right-0"
            )}
        >
            {count + elsewhere > 0 && (
                <Button
                    variant="ghost"
                    size="icon-large"
                    className={cn(PRESS, PLATE, "mr-1")}
                    aria-label={`Move one ${name} to the ${inMain ? "sideboard" : "maindeck"}`}
                    onClick={onMove}
                >
                    <ArrowRightLeft />
                </Button>
            )}
            {count > 0 && (
                <>
                    <Button
                        variant="ghost"
                        size="icon-large"
                        className={cn(PRESS, PLATE)}
                        aria-label={`Remove one ${name}`}
                        onClick={onRemove}
                    >
                        <Minus />
                    </Button>
                    <span className="w-6 text-center type-body font-bold tabular-nums">
                        {count}
                    </span>
                </>
            )}
            <Button
                variant="ghost"
                size="icon-large"
                className={cn(
                    PRESS,
                    count + elsewhere === 0
                        ? "text-surface-base hover:text-surface-base"
                        : PLATE
                )}
                aria-label={`Add one ${name}`}
                onClick={onAdd}
            >
                <Plus />
            </Button>
        </span>
    );
}
