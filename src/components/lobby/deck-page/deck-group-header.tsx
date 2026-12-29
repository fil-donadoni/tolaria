import type { ReactNode } from "react";
import ColorMark from "~/components/cards/color-mark";
import type { DeckGroup } from "~/lib/deck-page/deckPageTypes";
import { totalCopies } from "~/lib/deck-page/deckRows";

/** A group's heading, as Sideboarding heads a cascade: title, then count. */
export default function DeckGroupHeader({
    group,
    actions,
}: {
    group: DeckGroup;
    actions?: ReactNode;
}) {
    return (
        <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="flex items-center gap-1.5 text-parchment">
                {group.color && (
                    <span aria-hidden>
                        <ColorMark color={group.color} size={14} />
                    </span>
                )}
                {group.title}
                {actions}
            </span>
            <span className="text-text-muted tabular-nums">
                {totalCopies(group.rows)}
            </span>
        </div>
    );
}
