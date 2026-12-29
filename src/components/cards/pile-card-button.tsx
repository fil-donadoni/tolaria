import type { ComponentProps } from "react";
import SideboardCardImage from "~/components/board/sideboarding/sideboard-card-image";
import { pileEdgeShadow } from "~/lib/sideboard-pool";
import { cn } from "~/lib/utils";

/** Px of each cascaded card left visible: its printed name bar. */
export const PILE_PEEK_PX = 36;

const BADGE_TONE = {
    gained: "bg-success text-surface-base",
    reduced: "bg-black/90 text-white ring-2 ring-danger",
    same: "bg-black/90 text-white ring-1 ring-white/35",
} as const;

/**
 * One card of a cascade: the printed face as a button, an edge per extra copy
 * and ONE ×N badge off the right edge. Sideboarding (issue #9820) and the deck
 * page (issue #15161) draw the same card; what a press does is the caller's.
 *
 * The hover lift is read off the wrapper, which stays put: a card that moved
 * out from under the pointer would drop, rise and drop again.
 */
export default function PileCardButton({
    cardId,
    name,
    count,
    current = false,
    badge = "same",
    className,
    ...button
}: Omit<ComponentProps<"button">, "type" | "style" | "children" | "name"> & {
    cardId: string;
    name: string;
    count: number;
    /** The card the preview column shows: ringed where that column exists. */
    current?: boolean;
    /** The ×N badge's tone; `null` draws no badge and no pile. */
    badge?: keyof typeof BADGE_TONE | null;
}) {
    return (
        <div className="group/tile">
            <button
                {...button}
                type="button"
                className={cn(
                    "relative block w-full card-corner transition-[translate,scale,filter] duration-(--motion-base) ease-(--motion-ease-standard) select-none [-webkit-touch-callout:none] group-hover/tile:-translate-y-1",
                    current &&
                        "lg:ring-2 lg:ring-accent lg:ring-offset-2 lg:ring-offset-surface",
                    className
                )}
                style={{ boxShadow: pileEdgeShadow(badge ? count : 1) }}
            >
                <SideboardCardImage cardId={cardId} name={name} />
                {badge && (
                    <span
                        data-copy-badge={badge}
                        className={cn(
                            "absolute top-[5px] -right-2.5 min-w-[26px] rounded-full px-1.5 text-center type-secondary leading-[20px] font-bold tabular-nums shadow-resting",
                            BADGE_TONE[badge]
                        )}
                    >
                        ×{count}
                    </span>
                )}
            </button>
        </div>
    );
}
