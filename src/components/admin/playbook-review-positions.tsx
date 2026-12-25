import { Check } from "lucide-react";
import type { PlaybookReviewState } from "~/hooks/usePlaybookReview";
import SegmentedControl from "@/components/ui/segmented-control";

/** Every position of the review as its number, the ruled ones ticked: jump to
 *  any of them, back to one already ruled included. */
export default function PlaybookReviewPositions({
    review,
}: {
    review: PlaybookReviewState;
}) {
    return (
        <SegmentedControl
            ariaLabel="Position"
            className="flex-wrap"
            itemClassName="tabular-nums"
            value={review.open?.positionId}
            onChange={review.openPosition}
            options={review.positions.map((p, i) => {
                const ruled = review.rulings.has(p.positionId);
                return {
                    value: p.positionId,
                    label: (
                        <span className="inline-flex items-center gap-1">
                            {i + 1}
                            {ruled && <Check aria-hidden className="size-3" />}
                        </span>
                    ),
                    ariaLabel: `Position ${i + 1}${ruled ? ", ruled" : ""}`,
                    hint: `${p.deck} vs ${p.opponentDeck}`,
                };
            })}
        />
    );
}
