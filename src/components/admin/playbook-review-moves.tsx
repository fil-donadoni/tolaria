import { HOTKEYS, REVIEW_MOVE_HOTKEYS } from "~/lib/hotkeys";
import type { ReviewCandidateMarks } from "./playbook-review-model";
import ReviewMoveButton, { type ReviewMoveMark } from "./review-move-button";

const marksOf = (m: ReviewCandidateMarks): ReviewMoveMark[] => [
    ...(m.model ? [{ by: "model", text: "model" } as const] : []),
    ...(m.bot ? [{ by: "bot", text: "Bot" } as const] : []),
    ...(m.owner ? [{ by: "you", text: "you" } as const] : []),
];

/** A double-click's second press lands on the NEXT position's buttons: only
 *  the first press of a run rules. */
const firstPress = (event: { detail: number }, act: () => void) => {
    if (event.detail <= 1) act();
};

/** The candidate moves, one full-width button each, and "Both stand" as the
 *  last row when a model answered. `pairing` = "Both stand" was pressed and
 *  waits for the move that stands beside the model's. */
export default function PlaybookReviewMoves({
    marks,
    pairing,
    onPick,
    onBothStand,
}: {
    marks: readonly ReviewCandidateMarks[];
    pairing: boolean;
    onPick: (index: number) => void;
    onBothStand: () => void;
}) {
    const modelAnswered = marks.some((m) => m.model);
    return (
        <div
            role="group"
            aria-label="Which move is right?"
            className="flex flex-col gap-2"
        >
            {marks.map((m, i) => (
                <ReviewMoveButton
                    key={i}
                    marks={marksOf(m)}
                    data-testid="playbook-review-move"
                    keycap={REVIEW_MOVE_HOTKEYS[i]}
                    disabled={pairing && m.model}
                    onClick={(event) => firstPress(event, () => onPick(i))}
                >
                    {m.label}
                </ReviewMoveButton>
            ))}
            {modelAnswered && marks.length > 1 && (
                <ReviewMoveButton
                    variant={pairing ? "pending" : "secondary"}
                    aria-pressed={pairing}
                    keycap={HOTKEYS.reviewBothStand}
                    onClick={(event) => firstPress(event, onBothStand)}
                >
                    {pairing
                        ? "Both stand: now press the other right move"
                        : "Both stand"}
                </ReviewMoveButton>
            )}
        </div>
    );
}
