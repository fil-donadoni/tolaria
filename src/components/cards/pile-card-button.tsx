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
    illegal = false,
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
    /** The format refuses this card: a red edge and a red veil, all over it. */
    illegal?: boolean;
}) {
    return (
        <div className="group/tile">
            <button
                {...button}
                type="button"
                aria-current={current || undefined}
                className={cn(
                    "relative isolate block w-full card-corner transition-[translate,scale,filter] duration-(--motion-base) ease-(--motion-ease-standard) select-none [-webkit-touch-callout:none] group-hover/tile:-translate-y-1",
                    // Inside the card's own corner: the pile's edges own the button's box-shadow.
                    current &&
                        "card-ring [--card-ring-color:var(--color-accent)] [--card-ring-w:3px]",
                    className
                )}
                style={{ boxShadow: pileEdgeShadow(badge ? count : 1) }}
            >
                <SideboardCardImage cardId={cardId} name={name} />
                {illegal && (
                    <span
                        aria-hidden
                        data-illegal
                        className={cn(
                            "pointer-events-none absolute inset-0 card-corner border-3 border-danger bg-danger/40",
                            // Still seen inside the selection ring.
                            current && "border-6"
                        )}
                    />
                )}
                {badge && (
                    <span
                        data-copy-badge={badge}
                        className={cn(
                            "absolute top-[5px] -right-2.5 z-30 transition-opacity duration-(--motion-base) pointer-fine:group-focus-within/edit:opacity-0 pointer-fine:group-hover/edit:opacity-0 min-w-[26px] rounded-full px-1.5 text-center type-secondary leading-[20px] font-bold tabular-nums shadow-resting",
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
