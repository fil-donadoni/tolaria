import type { PlaybookReviewState } from "~/hooks/usePlaybookReview";
import EmptyState from "@/components/ui/empty-state";
import PlaybookReviewDecision from "./playbook-review-decision";
import PlaybookReviewFile from "./playbook-review-file";
import PlaybookReviewPositions from "./playbook-review-positions";
import VerdictRealBoard from "./verdict-real-board";

/**
 * The Playbook review on one screen (issue #13801): the board from the page's
 * top edge to its bottom, and beside it the file, the positions and the
 * decision, so nothing the owner reads or presses is below the fold. On a
 * narrow screen the board stacks above the rest.
 *
 * Two grid children of the page's own grid (`admin-verdicts.route.tsx`): the
 * panel sits under the tabs, the board beside both. The review is the
 * disagreement review's board with the position's setup steps applied (issue
 * #13988); nothing here reaches the server but that stateless board query.
 */
export default function PlaybookReview({
    review,
}: {
    review: PlaybookReviewState;
}) {
    const { open } = review;
    return (
        <>
            <div className="flex min-w-0 flex-col lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:min-h-0">
                {open === null ? (
                    <EmptyState
                        className="p-8"
                        message="No review is loaded"
                        description="Load an owner sample to see its positions on the board."
                    />
                ) : (
                    <VerdictRealBoard
                        fill
                        judgement={{
                            spec: open.spec,
                            setup: open.setup,
                            seat: open.seat,
                        }}
                    />
                )}
            </div>
            <section
                aria-label="Playbook review"
                className="flex min-w-0 flex-col gap-3 border-[var(--hairline)] bg-surface p-3 lg:min-h-0 lg:overflow-y-auto lg:border-r"
            >
                <PlaybookReviewFile review={review} />
                {open !== null && (
                    <>
                        <PlaybookReviewPositions review={review} />
                        <PlaybookReviewDecision
                            key={open.positionId}
                            position={open}
                            ruling={review.rulings.get(open.positionId)}
                            onRule={review.rule}
                        />
                    </>
                )}
            </section>
        </>
    );
}
