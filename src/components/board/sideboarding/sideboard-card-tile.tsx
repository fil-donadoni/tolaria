import { useRef } from "react";
import {
    copiesIn,
    otherZone,
    zoneChange,
    type SideboardPoolRow,
    type SideboardTileHandlers,
    type SideboardZone,
} from "~/lib/sideboard-pool";
import { cn } from "~/lib/utils";
import SideboardMoveButton from "./sideboard-move-button";
import PileCardButton, {
    PILE_PEEK_PX,
} from "~/components/cards/pile-card-button";

/** One card of a cascade (issue #9820): the printed face, cascaded so only
 *  its name bar shows unless it is the column's last; a pile of 2+ draws an
 *  edge per extra copy; ONE ×N badge hangs off the right edge, coloured by
 *  the change. A click selects the card (issue #15196) and the button that
 *  hovering shows moves one copy; Shift+click on either moves every copy, a
 *  tap one, and a press can also start a drag. */
export default function SideboardCardTile({
    row,
    zone,
    last,
    focusId,
    onPick,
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
    const pointer = useRef<string | null>(null);
    return (
        <li
            data-row-id={row.cardId}
            className="group/edit relative"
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
                data-deck-card={row.cardId}
                onPointerDown={(e) => {
                    pointer.current = e.pointerType;
                    if (!disabled) onDragStart(e, row.cardId, zone);
                }}
                onContextMenu={(e) => e.preventDefault()}
                onClick={(e) => {
                    if (suppressClick.current) return;
                    // `detail` is 0 for a key press, which no pointer preceded.
                    const by =
                        e.detail === 0
                            ? "key"
                            : pointer.current === "mouse"
                              ? "mouse"
                              : "tap";
                    onPick(row.cardId, by, e.currentTarget);
                    if (e.shiftKey || by === "tap")
                        onMove(row.cardId, to, e.shiftKey);
                }}
                aria-label={`${row.name}, ${here} ${here === 1 ? "copy" : "copies"}`}
                className={cn(
                    "cursor-grab touch-pan-y disabled:cursor-default",
                    row.cardId === draggingId && "scale-[0.97] brightness-75"
                )}
            />
            {!disabled && (
                <SideboardMoveButton row={row} to={to} onMove={onMove} />
            )}
        </li>
    );
}
