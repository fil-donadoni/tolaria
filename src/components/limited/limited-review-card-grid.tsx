import CardTile from "~/components/cards/card-tile";
import type { ReviewCard } from "~/lib/limited/limitedReviewGroups";
import { ControlTooltip } from "~/components/ui/control-tooltip";

/** A wrapped grid of card faces at `zoom` px wide (issue #5392), each the
 *  one `CardTile` in its `preview` context (issue #11638). A face with
 *  `count` > 1 wears a ×N badge, one with `caption` a pick label; both are
 *  labels, not controls. */
export default function LimitedReviewCardGrid({
    cards,
    zoom,
    ordered = false,
}: {
    cards: ReviewCard[];
    zoom: number;
    /** An `<ol>` when the sequence carries the meaning (pick order). */
    ordered?: boolean;
}) {
    const Tag = ordered ? "ol" : "ul";
    return (
        <Tag
            className="flex list-none flex-wrap gap-2 p-0"
            style={{ "--card-w": `${zoom}px` } as React.CSSProperties}
        >
            {cards.map((card) => (
                <ControlTooltip
                    key={card.key}
                    label={
                        card.caption
                            ? `${card.caption} — ${card.cardName}`
                            : card.cardName
                    }
                    trigger={
                        <li data-card-name={card.cardName}>
                            <CardTile
                                cardId={card.cardId}
                                size="medium"
                                context="preview"
                                count={card.count}
                                caption={card.caption}
                            />
                        </li>
                    }
                />
            ))}
        </Tag>
    );
}
