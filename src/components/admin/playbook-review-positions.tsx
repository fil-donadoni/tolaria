import type { PlaybookReviewState } from "~/hooks/usePlaybookReview";
import SegmentedControl from "@/components/ui/segmented-control";

/** Every position of the review as its number, the ruled ones green: jump
 *  to any of them, back to one already ruled included. */
export default function PlaybookReviewPositions({
    review,
}: {
    review: PlaybookReviewState;
}) {
    return (
        <SegmentedControl
            ariaLabel="Position"
            className="flex-wrap border-0 bg-transparent p-0"
            itemClassName="size-7 min-w-[var(--touch-min)] p-0 tabular-nums aria-checked:font-bold"
            value={review.open?.positionId}
            onChange={review.openPosition}
            options={review.positions.map((p, i) => {
                const ruled = review.rulings.has(p.positionId);
                return {
                    value: p.positionId,
                    label: i + 1,
                    done: ruled,
                    ariaLabel: `Position ${i + 1}${ruled ? ", ruled" : ""}`,
                    hint: `${p.deck} vs ${p.opponentDeck}`,
                };
            })}
        />
    );
}
