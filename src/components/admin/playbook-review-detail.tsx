import type { ReviewPosition, ReviewRuling } from "@convex/playbookReviewFile";
import { Button } from "@/components/ui/button";
import VerdictRealBoard from "./verdict-real-board";
import PlaybookReviewRuling from "./playbook-review-ruling";
import {
    reviewCandidateMarks,
    reviewRulingLabel,
    movesLine,
} from "./playbook-review-model";

/**
 * One Synthetic Verdict opened (issue #11779): the real board, read-only —
 * the disagreement review's own board, drawn after the position's setup steps
 * (issue #13988) — the candidates as the model was
 * shown them, marked with the model's move, the Bot's and the owner's, the
 * model's reasoning and Factors, and the ruling. A ruling can be changed
 * until the file is downloaded; the download carries the last one.
 */
export default function PlaybookReviewDetail({
    position,
    ruling,
    onRule,
    onBack,
}: {
    position: ReviewPosition;
    ruling: ReviewRuling | undefined;
    onRule: (ruling: ReviewRuling) => void;
    onBack: () => void;
}) {
    const marks = reviewCandidateMarks(position, ruling);
    return (
        <section
            data-testid="playbook-review-detail"
            className="flex min-w-0 flex-col gap-4"
        >
            <div>
                <Button type="button" variant="secondary" onClick={onBack}>
                    Back to the list
                </Button>
            </div>
            <p className="text-xs text-text-muted">
                {position.decisionClass} · {position.plan} · {position.deck} vs{" "}
                {position.opponentDeck} ({position.pool})
            </p>
            <VerdictRealBoard
                judgement={{
                    spec: position.spec,
                    setup: position.setup,
                    seat: position.seat,
                }}
            />
            <p
                data-testid="playbook-review-moves"
                className="text-sm font-semibold text-text"
            >
                {movesLine(position)}
            </p>
            <ol className="flex flex-col gap-1">
                {marks.map((m, i) => (
                    <li
                        key={i}
                        data-testid="playbook-review-candidate"
                        className="flex flex-wrap items-baseline gap-x-2 text-sm text-text"
                    >
                        <span className="break-words">
                            {i + 1}. {m.label}
                        </span>
                        {m.model && (
                            <span className="text-xs font-semibold text-signal-self">
                                model
                            </span>
                        )}
                        {m.bot && (
                            <span className="text-xs font-semibold text-signal-opponent">
                                Bot
                            </span>
                        )}
                        {m.owner && (
                            <span className="text-xs font-semibold text-text">
                                you
                            </span>
                        )}
                    </li>
                ))}
            </ol>
            <article className="flex min-w-0 flex-col gap-1 rounded-sm border border-border-subtle p-3">
                <h3 className="text-sm font-semibold text-text">
                    The model's reasoning
                </h3>
                <p className="whitespace-pre-wrap break-words text-sm text-text-muted">
                    {position.model.reasoning || "No reasoning was recorded."}
                </p>
                {position.model.factors.length > 0 && (
                    <p className="break-words text-xs text-text-muted">
                        Factors: {position.model.factors.join("; ")}
                    </p>
                )}
                <p className="break-words text-xs text-text-muted">
                    Texts read: {position.model.textsRead.join(", ") || "none"}
                </p>
            </article>
            {ruling !== undefined && (
                <p className="break-words text-sm text-text">
                    {reviewRulingLabel(position, ruling)}
                    {ruling.note ? ` — ${ruling.note}` : ""}
                </p>
            )}
            <PlaybookReviewRuling
                key={`${position.positionId}:${ruling?.ruling ?? "none"}`}
                position={position}
                ruling={ruling}
                onRule={onRule}
            />
        </section>
    );
}
