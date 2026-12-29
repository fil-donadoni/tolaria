// PROTOTYPE B — no satellite cards at all: a shelf of rows over the host's
// text box (unreadable at board size anyway), one row per attachment with its
// art, its name and its counters. Never overhangs, so it can neither cover a
// neighbour nor be covered. A row is the attachment: click, menu, preview.
import ProtoArt from "./proto-art";
import ProtoCounters from "./proto-counters";
import ProtoHit from "./proto-hit";
import { ringShadow } from "./ring-color";
import { getCounterDisplays } from "~/lib/counters";
import type { CardInstance } from "~/types/game";
import type { AttachedVariantProps } from "./att-proto-types";

/** Rows that fit: fewer when the host shows counters of its own (they sit at
 *  its centre), one on a landscape phone, whose cards are 43px wide. */
function maxRows(host: CardInstance): number {
    if (window.innerHeight < 500) return 1;
    return getCounterDisplays(host).length > 0 ? 2 : 3;
}

export default function VariantBShelf({
    host,
    rows,
    renderCard,
    openPile,
}: AttachedVariantProps) {
    const max = maxRows(host);
    const over = rows.length > max;
    const shown = over ? rows.slice(0, max - 1) : rows;
    const tapped = host.isTapped === true;
    return (
        <div
            data-att-shelf
            className="@container absolute z-20 flex flex-col gap-0.5"
            // A tapped host is drawn turned: the shelf follows what is drawn.
            style={{
                left: tapped ? "0%" : "4%",
                right: tapped ? "-17%" : "4%",
                bottom: tapped ? "18%" : "17%",
            }}
        >
            {shown.map((r) => (
                <div
                    key={r.card.id}
                    data-att-row
                    className="relative flex h-5 items-center gap-1 overflow-hidden rounded-control bg-surface-base pr-0.5 shadow-raised"
                    style={{
                        marginLeft: r.depth * 8,
                        boxShadow: ringShadow(r.ringClass),
                    }}
                >
                    <span className="relative h-5 w-6 shrink-0 overflow-hidden">
                        <ProtoArt card={r.card} />
                    </span>
                    <span className="hidden min-w-0 flex-1 truncate type-secondary text-parchment @min-[80px]:block">
                        {r.name}
                    </span>
                    <span className="ml-auto flex shrink-0 gap-0.5">
                        <ProtoCounters card={r.card} />
                    </span>
                    <ProtoHit>{renderCard(r.card)}</ProtoHit>
                </div>
            ))}
            {over && (
                <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        openPile();
                    }}
                    className="flex h-5 cursor-pointer items-center justify-center gap-1 rounded-control bg-surface-base type-secondary text-parchment shadow-raised"
                >
                    {shown.length
                        ? `+${rows.length - shown.length}`
                        : `×${rows.length}`}
                    {rows.slice(shown.length).map((r) => (
                        <ProtoCounters key={r.card.id} card={r.card} />
                    ))}
                </button>
            )}
        </div>
    );
}
