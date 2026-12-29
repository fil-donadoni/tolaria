import { ArrowRightLeft } from "lucide-react";
import { Button } from "~/components/ui/button";
import {
    zoneName,
    type SideboardPoolRow,
    type SideboardZone,
} from "~/lib/sideboard-pool";

/** The move a pointed-at card offers, in place of its ×N badge (issue #15196):
 *  one copy, or every copy with Shift. As tall as the strip of card a cascade
 *  leaves visible, like the deck editor's copy controls. */
export default function SideboardMoveButton({
    row,
    to,
    onMove,
}: {
    row: SideboardPoolRow;
    to: SideboardZone;
    onMove: (cardId: string, to: SideboardZone, all: boolean) => void;
}) {
    return (
        <Button
            variant="ghost"
            size="icon-large"
            aria-label={`Move one ${row.name} to the ${zoneName(to)}`}
            onClick={(e) => onMove(row.cardId, to, e.shiftKey)}
            className="pointer-events-none absolute top-0 -right-2.5 z-10 size-[max(2.25rem,var(--touch-min))] rounded-full bg-surface-elevated text-parchment opacity-0 shadow-raised ring-1 ring-border-strong transition-opacity duration-(--motion-base) ring-inset group-focus-within/edit:pointer-events-auto group-focus-within/edit:opacity-100 group-hover/edit:pointer-events-auto group-hover/edit:opacity-100 hover:bg-accent hover:text-surface-base pointer-coarse:hidden [&_svg]:size-6"
        >
            <ArrowRightLeft />
        </Button>
    );
}
