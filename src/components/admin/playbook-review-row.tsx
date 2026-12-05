import type { ReviewPosition, ReviewRuling } from "@convex/playbookReviewFile";
import { Button } from "@/components/ui/button";
import { movesLine, reviewRulingLabel } from "./playbook-review-model";

/** One Synthetic Verdict in the review list: its Decision Class, plan and
 *  deck, the model's move and the Bot's, and whether it is ruled. */
export default function PlaybookReviewRow({
    index,
    position,
    ruling,
    onOpen,
}: {
    index: number;
    position: ReviewPosition;
    ruling: ReviewRuling | undefined;
    onOpen: () => void;
}) {
    return (
        <li>
            <Button
                size="large"
                type="button"
                variant="ghost"
                data-testid="playbook-review-row"
                onClick={onOpen}
                className="h-auto w-full min-w-0 flex-col items-start justify-start gap-1 whitespace-normal rounded-sm border border-border-subtle/40 p-3 text-left transition-colors hover:border-border-accent"
            >
                <span className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span
                        className={`text-xs font-semibold ${
                            ruling === undefined
                                ? "text-danger-strong"
                                : "text-signal-self"
                        }`}
                    >
                        {index + 1}. {reviewRulingLabel(position, ruling)}
                    </span>
                    <span className="text-xs text-text-muted">
                        {position.decisionClass} · {position.plan} ·{" "}
                        {position.deck} vs {position.opponentDeck}
                    </span>
                </span>
                <span className="break-words text-sm text-text">
                    {movesLine(position)}
                </span>
            </Button>
        </li>
    );
}
