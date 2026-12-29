// PROTOTYPE — throwaway. Sideboarding's card tile, read-only: same face, same
// pile edges, same ×N badge. The real page EXTRACTS this from
// `sideboard-card-tile.tsx`, so both screens render one component.
import SideboardCardImage from "~/components/board/sideboarding/sideboard-card-image";
import { pileEdgeShadow } from "~/lib/sideboard-pool";
import { cn } from "~/lib/utils";
import type { Row } from "./deck-model";
import type { CardReader } from "./use-card-reader";

/** Px of each cascaded card left visible: its printed name bar. */
export const PEEK_PX = 36;

export default function DeckCardTile({
    row,
    reader,
    dimmed = false,
    badge = true,
}: {
    row: Pick<Row, "cardId" | "name" | "count">;
    reader: CardReader;
    dimmed?: boolean;
    badge?: boolean;
}) {
    // The lift is read off a wrapper that stays put: a card that moved out from
    // under the pointer would drop, rise and drop again.
    return (
        <div className="group/tile">
            <button
                type="button"
                {...reader.hoverProps(row.cardId)}
                onFocus={() => reader.focusCard(row.cardId)}
                onClick={() => reader.inspect(row.cardId)}
                aria-label={`${row.count} ${row.name}`}
                className={cn(
                    "relative block w-full card-corner transition-[translate,filter] duration-(--motion-base) ease-(--motion-ease-standard) select-none [-webkit-touch-callout:none] group-hover/tile:-translate-y-1",
                    reader.current === row.cardId &&
                        "lg:ring-2 lg:ring-accent lg:ring-offset-2 lg:ring-offset-surface",
                    dimmed && "brightness-35 saturate-50"
                )}
                style={{ boxShadow: pileEdgeShadow(badge ? row.count : 1) }}
            >
                <SideboardCardImage cardId={row.cardId} name={row.name} />
                {badge && (
                    <span className="absolute top-[5px] -right-2.5 min-w-[26px] rounded-full bg-black/90 px-1.5 text-center type-secondary leading-[20px] font-bold text-white tabular-nums shadow-resting ring-1 ring-white/35">
                        ×{row.count}
                    </span>
                )}
            </button>
        </div>
    );
}
