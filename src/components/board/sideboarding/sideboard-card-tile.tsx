import {
    copiesIn,
    otherZone,
    zoneChange,
    zoneName,
    type SideboardPoolRow,
    type SideboardTileHandlers,
    type SideboardZone,
} from "~/lib/sideboard-pool";
import { cn } from "~/lib/utils";
import PileCardButton, {
    PILE_PEEK_PX,
} from "~/components/cards/pile-card-button";

/** One card of a cascade (issue #9820): the printed face, cascaded so only
 *  its name bar shows unless it is the column's last; a pile of 2+ draws an
 *  edge per extra copy; ONE ×N badge hangs off the right edge, coloured by
 *  the change. Click = one copy to the other zone, Shift+click = every copy;
 *  a press can also start a drag. */
export default function SideboardCardTile({
    row,
    zone,
    last,
    focusId,
    onFocus,
    onMove,
    onDragStart,
    suppressClick,
    draggingId,
    disabled,
}: {
    row: SideboardPoolRow;
    zone: SideboardZone;
    last: boolean;
} & SideboardTileHandlers) {
    const here = copiesIn(row, zone);
    const to = otherZone(zone);
    const change = zoneChange(row, zone);
    return (
        <li
            data-row-id={row.cardId}
            className="relative"
            style={{ height: last ? undefined : PILE_PEEK_PX }}
            onDragStart={(e) => e.preventDefault()}
        >
            <PileCardButton
                cardId={row.cardId}
                name={row.name}
                count={here}
                badge={change}
                current={row.cardId === focusId}
                disabled={disabled}
                data-sideboard-card={row.cardId}
                data-zone={zone}
                onPointerEnter={() => onFocus(row.cardId)}
                onFocus={() => onFocus(row.cardId)}
                onPointerDown={(e) => {
                    if (!disabled) onDragStart(e, row.cardId, zone);
                }}
                onContextMenu={(e) => e.preventDefault()}
                onClick={(e) => {
                    if (suppressClick.current) return;
                    onMove(row.cardId, to, e.shiftKey);
                }}
                aria-label={`${row.name}, ${here} ${here === 1 ? "copy" : "copies"}. Move one to the ${zoneName(to)}`}
                className={cn(
                    "cursor-grab touch-pan-y disabled:cursor-default",
                    row.cardId === draggingId && "scale-[0.97] brightness-75"
                )}
            />
        </li>
    );
}
